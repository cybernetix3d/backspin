import { meterStep } from '../shared/meter'
import type { DeckId, EngineCommand, EngineState } from '../shared/types'
import { encodeDeckLights, encodeMeter, encodeSharedLights, JOG_TICKS_PER_REV, type ControlEvent } from './flx4'
import type { MixerState } from './mixer'
import { PADS, type Performance } from './performance'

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

type Pressed = Extract<
  ControlEvent,
  {
    type:
      | 'toStart'
      | 'sync'
      | 'tempoRange'
      | 'loopIn'
      | 'loopOut'
      | 'loopToggle'
      | 'loopScale'
      | 'padMode'
      | 'fxToggle'
      | 'fxSelect'
      | 'fxBeats'
      | 'smartFader'
      | 'smartCfx'
  }
>

/** Turns controller events into engine commands, and engine state into lights. */
export class Bindings {
  onLoadRequest: (deck: DeckId) => void = () => {}
  /** Steps of the browse knob, positive for down the list. */
  onBrowse: (steps: number) => void = () => {}
  onBrowsePress: () => void = () => {}

  private state: EngineState | null = null
  private readonly touching = [false, false]
  private readonly cueHeld = [false, false]
  private readonly nudgeTimer: (ReturnType<typeof setTimeout> | null)[] = [null, null]
  /** Recent edge ticks per deck, as [time ms, ticks], for the turning speed. */
  private readonly nudgeTicks: [number, number][][] = [[], []]
  private readonly seekTarget = [0, 0]
  private readonly seekAt = [-Infinity, -Infinity]
  /** Lights as last sent, by their first two bytes. Anything missing is sent next time. */
  private readonly sent = new Map<number, number>()
  private readonly meter = [0, 0]
  private meterAt = 0
  private connected = true

  constructor(
    private readonly send: (cmd: EngineCommand) => void,
    private readonly led: (bytes: number[]) => void,
    private readonly mixer: MixerState,
    private readonly perf: Performance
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
        this.perf.tempo(ev.deck, ev.fader01)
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
      case 'shift':
        this.perf.setShift(ev.deck, ev.down)
        return
      case 'pad':
        this.perf.pad(ev.deck, ev.mode, ev.index, ev.down, ev.shift)
        return
      case 'fxDeck':
        this.perf.fxDeck(ev.deck, ev.on)
        return
      case 'fxToggle':
        this.perf.fxPress(ev.down)
        return
      case 'browseTurn':
        this.onBrowse(ev.ticks)
        return
      case 'browsePress':
        if (ev.down) this.onBrowsePress()
        return
      default:
        if (ev.down) this.press(ev)
    }
  }

  /** Buttons that only do something as they go down. */
  private press(ev: Pressed): void {
    const { perf } = this
    switch (ev.type) {
      case 'toStart':
        return this.send({ type: 'seek', deck: ev.deck, seconds: 0 })
      case 'sync':
        return perf.toggleSync(ev.deck)
      case 'tempoRange':
        return perf.cycleRange(ev.deck)
      case 'loopIn':
        return perf.loopIn(ev.deck)
      case 'loopOut':
        return perf.loopOut(ev.deck)
      case 'loopToggle':
        return perf.loopToggle(ev.deck)
      case 'loopScale':
        return perf.loopScale(ev.deck, ev.by)
      case 'padMode':
        return perf.setPadMode(ev.deck, ev.mode)
      case 'fxSelect':
        return perf.fxSelect(ev.step)
      case 'fxBeats':
        return perf.fxBeats(ev.step)
      case 'smartFader':
        return perf.toggleSmartFader()
      case 'smartCfx':
        return perf.toggleSmartCfx()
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
    this.perf.onState(s)
    if (!this.connected) return
    const now = Date.now()
    const elapsed = Math.min(0.2, (now - this.meterAt) / 1000)
    this.meterAt = now
    const { perf } = this
    const { cue, cueMaster } = this.mixer.positions
    this.show(
      encodeSharedLights({ master: cueMaster, fx: perf.fx.on, smartFader: perf.smartFader, smartCfx: perf.smartCfx })
    )
    for (const deck of DECKS) {
      const d = perf.decks[deck]
      this.show(
        encodeDeckLights(deck, {
          play: s[deck].playing,
          cue: s[deck].loaded,
          phones: cue[deck],
          sync: d.synced,
          loopIn: d.loopIn !== null,
          looping: s[deck].looping,
          hotCues: d.hotCues.map((c) => c !== null),
          buildPad: perf.builds.litPad(deck, now),
          loopPad: perf.activeLoopPad(deck)
        })
      )
      this.meter[deck] = meterStep(this.meter[deck], s[deck].level, elapsed)
      this.show([encodeMeter(deck, this.meter[deck])])
    }
  }

  private show(lights: number[][]): void {
    for (const bytes of lights) {
      const key = (bytes[0] << 8) | bytes[1]
      if (this.sent.get(key) === bytes[2]) continue
      this.sent.set(key, bytes[2])
      this.led(bytes)
    }
  }

  /** Call when the controller is unplugged or plugged back in. */
  onConnection(connected: boolean): void {
    this.connected = connected
    if (!connected) {
      // Nothing can be "held" on a controller that is gone.
      for (const deck of DECKS) {
        this.perf.setShift(deck, false)
        for (let i = 0; i < PADS; i++) this.perf.pad(deck, this.perf.decks[deck].padMode, i, false)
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
    this.sent.clear()
    if (this.state !== null) this.onState(this.state)
  }
}
