import { faderToRate } from '../audio/core/tempo'
import { meterStep } from '../shared/meter'
import type { DeckId, EngineCommand, EngineState } from '../shared/types'
import { encodeLed, encodeMasterCue, encodeMeter, JOG_TICKS_PER_REV, type ControlEvent } from './flx4'
import type { MixerState } from './mixer'

/** One turn of the jog is 1.8 s of audio, like a 33 1/3 rpm record. */
const SECONDS_PER_REV = 1.8
/**
 * The edge sends one tick per message, a few ms apart, so the nudge follows how
 * fast the edge turns over the last NUDGE_WINDOW_MS. Tim's gentle nudges ran at
 * 100-200 ticks a second, hard ones about 400 (measured 2026-12-15).
 */
const NUDGE_PER_TICK_PER_SEC = 0.0005
const NUDGE_WINDOW_MS = 80
const NUDGE_MAX = 0.2
const NUDGE_RELEASE_MS = 100
/** Fine-positioning steps closer together than this add up instead of restarting. */
const SEEK_CHAIN_MS = 250

const DECKS: DeckId[] = [0, 1]

/** Turns controller events into engine commands, and engine state into lights. */
export class Bindings {
  onLoadRequest: (deck: DeckId) => void = () => {}

  private state: EngineState | null = null
  private readonly touching = [false, false]
  private readonly cueHeld = [false, false]
  private readonly nudgeTimer: (ReturnType<typeof setTimeout> | null)[] = [null, null]
  /** Recent edge ticks per deck, as [time ms, ticks], for the turning speed. */
  private readonly nudgeTicks: [number, number][][] = [[], []]
  private readonly seekTarget = [0, 0]
  private readonly seekAt = [-Infinity, -Infinity]
  /** Lights as last sent; null = unknown, so the next state sends it. */
  private readonly ledPlay: (boolean | null)[] = [null, null]
  private readonly ledCue: (boolean | null)[] = [null, null]
  private readonly ledPhones: (boolean | null)[] = [null, null]
  private ledMaster: boolean | null = null
  private readonly meter = [0, 0]
  private readonly meterSent: (number | null)[] = [null, null]
  private meterAt = 0
  private connected = true

  constructor(
    private readonly send: (cmd: EngineCommand) => void,
    private readonly led: (bytes: number[]) => void,
    private readonly mixer: MixerState
  ) {}

  handle(ev: ControlEvent): void {
    switch (ev.type) {
      case 'play':
        if (!ev.down) return
        this.send({ type: this.state?.[ev.deck].playing ? 'pause' : 'play', deck: ev.deck })
        return
      case 'cue':
        this.cueHeld[ev.deck] = ev.down
        this.send({ type: ev.down ? 'cueDown' : 'cueUp', deck: ev.deck })
        return
      case 'tempo':
        // Range switching arrives in Phase 3; +/-10% until then.
        this.send({ type: 'setRate', deck: ev.deck, rate: faderToRate(ev.fader01, 0.1) })
        return
      case 'jogTouch':
        if (this.touching[ev.deck] === ev.down) return
        this.touching[ev.deck] = ev.down
        this.send({ type: ev.down ? 'scratchStart' : 'scratchEnd', deck: ev.deck })
        return
      case 'jogTurn':
        this.jog(ev.deck, ev.surface, ev.ticks)
        return
      case 'knob':
      case 'sharedKnob':
      case 'phones':
      case 'phonesMaster':
        this.mixer.handle(ev)
        return
      case 'load':
        this.onLoadRequest(ev.deck)
        return
      default:
        return // shift and browse get their jobs in later phases
    }
  }

  private jog(deck: DeckId, surface: 'top' | 'side', ticks: number): void {
    const seconds = (ticks / JOG_TICKS_PER_REV) * SECONDS_PER_REV
    if (surface === 'top' && this.touching[deck]) {
      this.send({ type: 'scratchMove', deck, seconds })
      return
    }
    const s = this.state?.[deck]
    if (s === undefined || !s.loaded) return
    if (s.playing) {
      const now = Date.now()
      const recent = this.nudgeTicks[deck].filter(([at]) => now - at < NUDGE_WINDOW_MS)
      recent.push([now, ticks])
      this.nudgeTicks[deck] = recent
      const perSec = (recent.reduce((sum, [, n]) => sum + n, 0) * 1000) / NUDGE_WINDOW_MS
      const bend = Math.min(NUDGE_MAX, Math.max(-NUDGE_MAX, perSec * NUDGE_PER_TICK_PER_SEC))
      this.send({ type: 'nudge', deck, bend })
      const t = this.nudgeTimer[deck]
      if (t !== null) clearTimeout(t)
      this.nudgeTimer[deck] = setTimeout(() => {
        this.nudgeTimer[deck] = null
        this.nudgeTicks[deck] = []
        this.send({ type: 'nudge', deck, bend: 0 })
      }, NUDGE_RELEASE_MS)
      return
    }
    // Paused: step through the track. State arrives ~60 times a second, the jog
    // sends faster than that, so keep our own running target between updates.
    const now = Date.now()
    const base = now - this.seekAt[deck] < SEEK_CHAIN_MS ? this.seekTarget[deck] : s.positionSec
    const target = Math.min(s.durationSec, Math.max(0, base + seconds))
    this.seekTarget[deck] = target
    this.seekAt[deck] = now
    this.send({ type: 'seek', deck, seconds: target })
  }

  /** Drives the lights. Sends only what changed. */
  onState(s: EngineState): void {
    this.state = s
    if (!this.connected) return
    const now = Date.now()
    const elapsed = Math.min(0.2, (now - this.meterAt) / 1000)
    this.meterAt = now
    const master = this.mixer.positions.cueMaster
    if (this.ledMaster !== master) {
      this.ledMaster = master
      this.led(encodeMasterCue(master))
    }
    for (const deck of DECKS) {
      const playing = s[deck].playing
      if (this.ledPlay[deck] !== playing) {
        this.ledPlay[deck] = playing
        this.led(encodeLed({ type: 'play', deck }, playing))
      }
      const loaded = s[deck].loaded
      if (this.ledCue[deck] !== loaded) {
        this.ledCue[deck] = loaded
        this.led(encodeLed({ type: 'cue', deck }, loaded))
      }
      const phones = this.mixer.positions.cue[deck]
      if (this.ledPhones[deck] !== phones) {
        this.ledPhones[deck] = phones
        this.led(encodeLed({ type: 'phones', deck }, phones))
      }
      this.meter[deck] = meterStep(this.meter[deck], s[deck].level, elapsed)
      const bytes = encodeMeter(deck, this.meter[deck])
      if (this.meterSent[deck] !== bytes[2]) {
        this.meterSent[deck] = bytes[2]
        this.led(bytes)
      }
    }
  }

  /** Call when the controller is unplugged or plugged back in. */
  onConnection(connected: boolean): void {
    this.connected = connected
    if (!connected) {
      // Nothing can be "held" on a controller that is gone.
      for (const deck of DECKS) {
        if (this.touching[deck]) {
          this.touching[deck] = false
          this.send({ type: 'scratchEnd', deck })
        }
        if (this.cueHeld[deck]) {
          this.cueHeld[deck] = false
          this.send({ type: 'cueUp', deck })
        }
        const t = this.nudgeTimer[deck]
        if (t !== null) {
          clearTimeout(t)
          this.nudgeTimer[deck] = null
          this.send({ type: 'nudge', deck, bend: 0 })
        }
      }
      return
    }
    this.mixer.connected()
    // The controller forgot its lights while unplugged: send them all again.
    this.ledMaster = null
    for (const deck of DECKS) {
      this.ledPlay[deck] = null
      this.ledCue[deck] = null
      this.ledPhones[deck] = null
      this.meterSent[deck] = null
    }
    if (this.state !== null) this.onState(this.state)
  }
}
