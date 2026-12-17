import type { FxKind, FxSetting } from '../../shared/fx'
import { PadFx } from './pad-fx'

const MAX_DELAY_SEC = 4
const ECHO_FEEDBACK = 0.6
const FADE_SEC = 0.02
/** How long clearing a tail takes: short enough to sound like a cut, long enough not to click. */
export const CUT_SEC = 0.0025
/** Quieter than this, a tail has finished and the effect can rest. */
const SILENT = 1e-5
const DEFAULT_BPM = 120

/** Repeats the sound every so many beats, fading each time. */
export class Echo {
  private l = new Float32Array(1)
  private r = new Float32Array(1)
  private at = 0
  private delay = 0
  private oldDelay = 0
  private fade = 1
  private send = 0
  private quiet = Infinity
  /** Samples into clearing the repeats, or -1 when not clearing. */
  private clearing = -1

  constructor(private rate: number) {
    this.setRate(rate)
  }
  setRate(rate: number): void {
    this.rate = rate
    this.l = new Float32Array(Math.ceil(rate * MAX_DELAY_SEC))
    this.r = new Float32Array(this.l.length)
    this.at = 0
    this.delay = 0
    this.quiet = Infinity
    this.clearing = -1
  }

  /** Fades the repeats out over 2.5 ms, then forgets them. Settings stay as they are. */
  clear(): void {
    if (this.quiet <= this.l.length) this.clearing = 0
  }

  /** Forgets the repeats at once. */
  forget(): void {
    this.l.fill(0)
    this.r.fill(0)
    this.delay = 0
    this.fade = 1
    this.send = 0
    this.quiet = Infinity
    this.clearing = -1
  }

  run(l: Float32Array, r: Float32Array, on: boolean, delaySec: number, depth: number): void {
    const size = this.l.length
    if (!on && this.quiet > size) return
    if (on) {
      const wanted = Math.min(size - 1, Math.max(64, Math.round(delaySec * this.rate)))
      // Tiny tempo changes would retune constantly: only move when it matters.
      if (this.delay === 0) this.delay = this.oldDelay = wanted
      else if (this.fade >= 1 && Math.abs(wanted - this.delay) > 32) {
        this.oldDelay = this.delay
        this.delay = wanted
        this.fade = 0
      }
    }
    const step = 1 / (this.rate * FADE_SEC)
    const cut = Math.ceil(this.rate * CUT_SEC)
    const target = on ? 1 : 0
    let peak = 0
    for (let i = 0; i < l.length; i++) {
      const hush = this.clearing < 0 ? 1 : Math.max(0, 1 - (this.clearing + i) / cut)
      this.send += Math.max(-step, Math.min(step, target - this.send))
      if (this.fade < 1) this.fade = Math.min(1, this.fade + step)
      const a = (this.at - this.delay + size) % size
      const b = (this.at - this.oldDelay + size) % size
      const wl = this.l[a] * this.fade + this.l[b] * (1 - this.fade)
      const wr = this.r[a] * this.fade + this.r[b] * (1 - this.fade)
      this.l[this.at] = l[i] * this.send + wl * ECHO_FEEDBACK
      this.r[this.at] = r[i] * this.send + wr * ECHO_FEEDBACK
      peak = Math.max(peak, Math.abs(this.l[this.at]), Math.abs(this.r[this.at]))
      l[i] += wl * depth * hush
      r[i] += wr * depth * hush
      this.at = (this.at + 1) % size
    }
    if (this.clearing >= 0) {
      this.clearing += l.length
      if (this.clearing >= cut) {
        this.forget()
        return
      }
    }
    this.quiet = peak < SILENT ? this.quiet + l.length : 0
    if (this.quiet > size) {
      this.l.fill(0)
      this.r.fill(0)
      this.delay = 0
    }
  }
}

const COMBS = [0.0253, 0.0269, 0.029, 0.0307, 0.0322, 0.0338]
const PASSES = [0.0126, 0.01]
const SPREAD_SEC = 0.0005

class Line {
  readonly buf: Float32Array
  at = 0
  damp = 0
  constructor(seconds: number, rate: number) {
    this.buf = new Float32Array(Math.max(1, Math.round(seconds * rate)))
  }
}

/** Empties delay lines. */
const silence = (lines: Line[]): void => {
  for (const line of lines) {
    line.buf.fill(0)
    line.damp = 0
  }
}

/** A room: many short echoes blurred together. */
export class Reverb {
  private combs: Line[][] = []
  private passes: Line[][] = []
  private send = 0
  private quiet = Infinity
  private rate = 1
  /** Samples into clearing the room, or -1 when not clearing. */
  private clearing = -1

  constructor(rate: number) {
    this.setRate(rate)
  }
  setRate(rate: number): void {
    this.rate = rate
    this.combs = [0, 1].map((c) => COMBS.map((s) => new Line(s + c * SPREAD_SEC, rate)))
    this.passes = [0, 1].map((c) => PASSES.map((s) => new Line(s + c * SPREAD_SEC, rate)))
    this.quiet = Infinity
    this.clearing = -1
  }

  /** Fades the room out over 2.5 ms, then forgets it. Settings stay as they are. */
  clear(): void {
    if (this.quiet <= this.rate) this.clearing = 0
  }

  /** Forgets the room at once. */
  forget(): void {
    for (const side of this.combs) silence(side)
    for (const side of this.passes) silence(side)
    this.send = 0
    this.quiet = Infinity
    this.clearing = -1
  }

  run(l: Float32Array, r: Float32Array, on: boolean, depth: number): void {
    if (!on && this.quiet > this.rate) return
    const step = 1 / (this.rate * FADE_SEC)
    const cut = Math.ceil(this.rate * CUT_SEC)
    const target = on ? 1 : 0
    const start = this.send
    let peak = 0
    for (let c = 0; c < 2; c++) {
      const buf = c === 0 ? l : r
      let send = start
      for (let i = 0; i < buf.length; i++) {
        send += Math.max(-step, Math.min(step, target - send))
        const x = buf[i] * send * 0.2
        let wet = 0
        for (const line of this.combs[c]) {
          const y = line.buf[line.at]
          line.damp = y * 0.7 + line.damp * 0.3
          if (Math.abs(line.damp) < 1e-18) line.damp = 0
          line.buf[line.at] = x + line.damp * 0.86
          if (++line.at === line.buf.length) line.at = 0
          wet += y
        }
        for (const line of this.passes[c]) {
          const y = line.buf[line.at]
          line.buf[line.at] = wet + y * 0.5
          wet = y - wet * 0.5
          if (++line.at === line.buf.length) line.at = 0
        }
        peak = Math.max(peak, Math.abs(wet))
        const hush = this.clearing < 0 ? 1 : Math.max(0, 1 - (this.clearing + i) / cut)
        buf[i] += wet * depth * hush
      }
      this.send = send
    }
    if (this.clearing >= 0) {
      this.clearing += l.length
      if (this.clearing >= cut) {
        this.forget()
        return
      }
    }
    this.quiet = peak < SILENT ? this.quiet + l.length : 0
  }
}

/** Mixes in a copy that is a few milliseconds late, sweeping back and forth. */
class Flanger {
  private l = new Float32Array(1)
  private r = new Float32Array(1)
  private at = 0
  private amount = 0
  private rate = 1

  constructor(rate: number) {
    this.setRate(rate)
  }
  setRate(rate: number): void {
    this.rate = rate
    this.l = new Float32Array(Math.ceil(rate * 0.012))
    this.r = new Float32Array(this.l.length)
    this.at = 0
  }

  run(
    l: Float32Array,
    r: Float32Array,
    on: boolean,
    phase: number,
    perSample: number,
    depth: number
  ): void {
    if (!on && this.amount === 0) return
    const size = this.l.length
    const step = 1 / (this.rate * FADE_SEC)
    const target = on ? depth : 0
    for (let i = 0; i < l.length; i++) {
      this.amount += Math.max(-step, Math.min(step, target - this.amount))
      const sweep = 0.5 - 0.5 * Math.cos(2 * Math.PI * (phase + i * perSample))
      const late = this.rate * (0.0006 + 0.006 * sweep)
      const whole = Math.floor(late)
      const part = late - whole
      const a = (this.at - whole + size) % size
      const b = (a - 1 + size) % size
      const wl = this.l[a] * (1 - part) + this.l[b] * part
      const wr = this.r[a] * (1 - part) + this.r[b] * part
      this.l[this.at] = l[i] + wl * 0.5 * this.amount
      this.r[this.at] = r[i] + wr * 0.5 * this.amount
      const dry = 1 - 0.4 * this.amount
      l[i] = l[i] * dry + wl * 0.6 * this.amount
      r[i] = r[i] * dry + wr * 0.6 * this.amount
      this.at = (this.at + 1) % size
    }
  }
}

/** Chops the sound on and off in time. */
class Trans {
  private amount = 0
  private gate = 1
  constructor(public rate: number) {}

  run(
    l: Float32Array,
    r: Float32Array,
    on: boolean,
    phase: number,
    perSample: number,
    depth: number
  ): void {
    if (!on && this.amount === 0) return
    const step = 1 / (this.rate * FADE_SEC)
    const edge = 1 / (this.rate * 0.003)
    const target = on ? depth : 0
    for (let i = 0; i < l.length; i++) {
      this.amount += Math.max(-step, Math.min(step, target - this.amount))
      const p = phase + i * perSample
      const open = p - Math.floor(p) < 0.5 ? 1 : 0
      this.gate += Math.max(-edge, Math.min(edge, open - this.gate))
      const gain = 1 - this.amount * (1 - this.gate)
      l[i] *= gain
      r[i] *= gain
    }
  }
}

/** One deck's effects. Only one is switched on at a time, but the last one's tail may still ring. */
export class DeckEffects {
  private readonly echo: Echo
  private readonly reverb: Reverb
  private readonly flanger: Flanger
  private readonly trans: Trans
  /** Roll and brake, which act on the deck's sound before the EQ (see `runPads`). */
  private readonly pads: PadFx
  private kind: FxKind | null = null
  private beats = 1
  private depth = 0.5
  private bpm = DEFAULT_BPM
  private firstBeatSec = 0

  constructor(private rate: number) {
    this.echo = new Echo(rate)
    this.reverb = new Reverb(rate)
    this.flanger = new Flanger(rate)
    this.trans = new Trans(rate)
    this.pads = new PadFx(rate)
  }

  setRate(rate: number): void {
    if (rate === this.rate) return
    this.rate = rate
    this.echo.setRate(rate)
    this.reverb.setRate(rate)
    this.flanger.setRate(rate)
    this.trans.rate = rate
    this.pads.setRate(rate)
  }

  /** Clears the echo and reverb tails over 2.5 ms, leaving the settings alone. */
  clearTails(): void {
    this.echo.clear()
    this.reverb.clear()
  }

  set(fx: FxSetting): void {
    this.kind = fx.kind
    if (fx.beats > 0) this.beats = fx.beats
    if (Number.isFinite(fx.depth)) this.depth = Math.min(1, Math.max(0, fx.depth))
    this.bpm = fx.bpm > 0 ? fx.bpm : DEFAULT_BPM
    this.firstBeatSec = fx.firstBeatSec
    this.pads.set(fx.kind, this.beats, this.bpm)
  }

  /**
   * Roll and brake, on the deck's sound straight from the deck, so the EQ and filter still
   * act on what they play. `speed` is the deck's rate.
   */
  runPads(l: Float32Array, r: Float32Array, speed: number): void {
    this.pads.run(l, r, speed)
  }

  /** `positionSec` and `speed` are the deck's, so repeats stay in time as the tempo moves. */
  run(l: Float32Array, r: Float32Array, positionSec: number, speed: number): void {
    const { kind, beats, depth, bpm } = this
    const beatsPerSec = (bpm / 60) * Math.min(4, Math.max(0.25, speed))
    const phase = ((positionSec - this.firstBeatSec) * bpm) / 60 / beats
    const perSample = beatsPerSec / beats / this.rate
    this.echo.run(l, r, kind === 'echo', beats / beatsPerSec, depth)
    this.reverb.run(l, r, kind === 'reverb', depth)
    this.flanger.run(l, r, kind === 'flanger', phase, perSample, depth)
    this.trans.run(l, r, kind === 'trans', phase, perSample, depth)
  }
}
