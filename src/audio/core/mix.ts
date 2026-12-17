import type { FxSetting } from '../../shared/fx'
import { neutralMixer, type MixerPositions } from '../../shared/mixer'
import type { DeckId, EngineCommand } from '../../shared/types'
import { DeckBuild } from './build'
import { bassSwapGain, crossfaderGain, eqGain, faderGain, fromCentre, trimGain } from './curves'
import { BandSplitter, Limiter, SweepFilter } from './dsp'
import { DeckEffects } from './effects'
import type { Sampler } from './sampler'
import type { DeckTransport } from './transport'

/** How quickly levels follow a knob: fast enough to feel direct, slow enough not to click. */
const GLIDE_SEC = 0.004

/** A glide only ever gets close to its target; this finishes the job, so silent means silent. */
const settle = (now: number, target: number): number =>
  Math.abs(now - target) < 1e-6 ? target : now

/** One deck's path: trim and EQ, then filter, then effects. Fader and headphone levels are applied when summing. */
class Channel {
  l = new Float32Array(0)
  r = new Float32Array(0)
  private low = new Float32Array(0)
  private mid = new Float32Array(0)
  private high = new Float32Array(0)
  private readonly split: [BandSplitter, BandSplitter]
  private readonly filter: SweepFilter
  readonly effects: DeckEffects
  /** The deck's build-up, heard after its effects. */
  readonly build: DeckBuild
  /** Targets and current values: low, mid, high (trim included), master send, headphone send. */
  readonly target = new Float64Array([1, 1, 1, 1, 0])
  readonly now = new Float64Array([1, 1, 1, 1, 0])
  filterTarget = 0
  /** Loudest sample since the level was last read. */
  peak = 0

  constructor(sampleRate: number) {
    this.split = [new BandSplitter(sampleRate), new BandSplitter(sampleRate)]
    this.filter = new SweepFilter(sampleRate)
    this.effects = new DeckEffects(sampleRate)
    this.build = new DeckBuild(sampleRate)
  }

  setRate(sampleRate: number): void {
    for (const s of this.split) s.setRate(sampleRate)
    this.filter.setRate(sampleRate)
    this.effects.setRate(sampleRate)
    this.build.setRate(sampleRate)
  }

  resize(n: number): void {
    this.l = new Float32Array(n)
    this.r = new Float32Array(n)
    this.low = new Float32Array(n)
    this.mid = new Float32Array(n)
    this.high = new Float32Array(n)
  }

  run(glide: number): void {
    const { low, mid, high, now, target } = this
    const g0 = now[0]
    const g1 = now[1]
    const g2 = now[2]
    for (let c = 0; c < 2; c++) {
      const buf = c === 0 ? this.l : this.r
      this.split[c].run(buf, low, mid, high)
      let a = g0
      let b = g1
      let d = g2
      for (let i = 0; i < buf.length; i++) {
        a += (target[0] - a) * glide
        b += (target[1] - b) * glide
        d += (target[2] - d) * glide
        buf[i] = low[i] * a + mid[i] * b + high[i] * d
      }
      now[0] = settle(a, target[0])
      now[1] = settle(b, target[1])
      now[2] = settle(d, target[2])
    }
    this.filter.run(this.l, this.r, this.filterTarget)
    let peak = this.peak
    for (let i = 0; i < this.l.length; i++) {
      peak = Math.max(peak, Math.abs(this.l[i]), Math.abs(this.r[i]))
    }
    this.peak = peak
  }
}

/**
 * The mixer: two decks in, master (outputs 1-2) and headphones (outputs 3-4) out.
 * Starts neutral with both faders up. Allocates only if the block size changes.
 */
export class Mixer {
  private readonly channels: [Channel, Channel]
  private readonly masterLimit: Limiter
  private readonly phonesLimit: Limiter
  private glide = 0
  /** Each deck's auto gain, applied with its trim. */
  private readonly autoGain = [1, 1]
  private positions: MixerPositions = neutralMixer(1)
  private masterToPhones = 1
  private masterToPhonesNow = 1
  private spare = new Float32Array(0)

  constructor(sampleRate: number) {
    this.channels = [new Channel(sampleRate), new Channel(sampleRate)]
    this.masterLimit = new Limiter(sampleRate)
    this.phonesLimit = new Limiter(sampleRate)
    this.setRate(sampleRate)
    this.set(neutralMixer(1))
  }

  setRate(sampleRate: number): void {
    this.glide = 1 - Math.exp(-1 / (sampleRate * GLIDE_SEC))
    for (const c of this.channels) c.setRate(sampleRate)
    this.masterLimit.setRate(sampleRate)
    this.phonesLimit.setRate(sampleRate)
  }

  setFx(deck: 0 | 1, fx: FxSetting): void {
    this.channels[deck].effects.set(fx)
  }

  startBuild(deck: DeckId, cmd: Extract<EngineCommand, { type: 'build' }>): void {
    this.channels[deck].build.start(cmd)
  }

  stopBuild(deck: DeckId, soft: boolean): void {
    this.channels[deck].build.off(soft)
  }

  /** Auto gain for a deck's track; anything not a sensible level is taken as 1. */
  setAutoGain(deck: DeckId, gain: number): void {
    this.autoGain[deck] = Number.isFinite(gain) && gain > 0 && gain <= 8 ? gain : 1
    this.set(this.positions)
  }

  set(p: MixerPositions): void {
    this.positions = p
    for (const deck of [0, 1] as const) {
      const knobs = p.channels[deck]
      const { target } = this.channels[deck]
      const trim = trimGain(knobs.trim) * this.autoGain[deck]
      target[0] = trim * eqGain(knobs.low) * (p.smartFader ? bassSwapGain(p.crossfader, deck) : 1)
      target[1] = trim * eqGain(knobs.mid)
      target[2] = trim * eqGain(knobs.high)
      target[3] = faderGain(knobs.fader) * crossfaderGain(p.crossfader, deck)
      target[4] = p.cue[deck] ? 1 - p.headphoneMix : 0
      this.channels[deck].filterTarget = fromCentre(knobs.filter)
    }
    this.masterToPhones = p.cueMaster ? 1 : p.headphoneMix
  }

  /** Loudest level on a deck since the last call, after trim, EQ and filter. */
  takeLevel(deck: 0 | 1): number {
    const { peak } = this.channels[deck]
    this.channels[deck].peak = 0
    return peak
  }

  /** With a sampler, it is mixed into the master after the faders and crossfader. */
  render(decks: [DeckTransport, DeckTransport], out: Float32Array[], sampler?: Sampler): void {
    const n = out[0].length
    if (this.spare.length !== n) {
      this.spare = new Float32Array(n)
      for (const c of this.channels) c.resize(n)
    }
    const [a, b] = this.channels
    const beforeA = decks[0].positionSec
    const beforeB = decks[1].positionSec
    decks[0].process(a.l, a.r)
    decks[1].process(b.l, b.r)
    a.effects.runPads(a.l, a.r, decks[0].speed)
    b.effects.runPads(b.l, b.r, decks[1].speed)
    a.run(this.glide)
    b.run(this.glide)
    a.effects.run(a.l, a.r, decks[0].positionSec, decks[0].speed)
    b.effects.run(b.l, b.r, decks[1].positionSec, decks[1].speed)
    // On the drop the deck's own echo and reverb tails go too, so nothing rings over it.
    if (a.build.run(a.l, a.r, beforeA, decks[0].positionSec)) a.effects.clearTails()
    if (b.build.run(b.l, b.r, beforeB, decks[1].positionSec)) b.effects.clearTails()

    const l = out[0]
    const r = out.length > 1 ? out[1] : this.spare
    const phones = out.length >= 4
    const glide = this.glide
    let sendA = a.now[3]
    let sendB = b.now[3]
    for (let i = 0; i < n; i++) {
      sendA += (a.target[3] - sendA) * glide
      sendB += (b.target[3] - sendB) * glide
      l[i] = a.l[i] * sendA + b.l[i] * sendB
      r[i] = a.r[i] * sendA + b.r[i] * sendB
    }
    a.now[3] = settle(sendA, a.target[3])
    b.now[3] = settle(sendB, b.target[3])
    // The master reaches the headphones below, so the sampler is heard there too.
    sampler?.run(l, r)
    this.masterLimit.run(l, r)
    if (!phones) return

    const pl = out[2]
    const pr = out[3]
    let cueA = a.now[4]
    let cueB = b.now[4]
    let master = this.masterToPhonesNow
    for (let i = 0; i < n; i++) {
      cueA += (a.target[4] - cueA) * glide
      cueB += (b.target[4] - cueB) * glide
      master += (this.masterToPhones - master) * glide
      pl[i] = a.l[i] * cueA + b.l[i] * cueB + l[i] * master
      pr[i] = a.r[i] * cueA + b.r[i] * cueB + r[i] * master
    }
    a.now[4] = settle(cueA, a.target[4])
    b.now[4] = settle(cueB, b.target[4])
    this.masterToPhonesNow = settle(master, this.masterToPhones)
    this.phonesLimit.run(pl, pr)
  }
}
