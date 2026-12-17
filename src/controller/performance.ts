// What the decks' performance controls do: tempo and Beat Sync, hot cues, loops,
// beat jump, pads, Beat FX and the two Smart buttons. The controller and the
// on-screen buttons both come through here, so they always behave the same.
import { faderToRate, type TempoRange } from '../audio/core/tempo'
import { shiftGrid, type BeatGrid } from '../audio/beatgrid'
import { fromCentre } from '../audio/core/curves'
import { FX_BEATS, FX_KINDS, type FxKind, type FxSetting } from '../shared/fx'
import type { DeckId, EngineCommand, EngineState, HotCue } from '../shared/types'
import { BuildControl } from './build'
import type { MixerState } from './mixer'

export type PadMode = 'hotcue' | 'padfx' | 'beatjump' | 'beatloop' | 'build'
export type HotCues = (HotCue | null)[]

export const PADS = 8
export const JUMP_BEATS: readonly number[] = [-1, 1, -2, 2, -4, 4, -8, 8]
export const LOOP_BEATS: readonly number[] = [0.25, 0.5, 1, 2, 4, 8, 16, 32]
export const PAD_FX: readonly { kind: FxKind; beats: number }[] = [
  { kind: 'echo', beats: 0.25 },
  { kind: 'echo', beats: 0.5 },
  { kind: 'echo', beats: 1 },
  { kind: 'reverb', beats: 1 },
  { kind: 'trans', beats: 0.25 },
  { kind: 'trans', beats: 0.5 },
  { kind: 'flanger', beats: 4 },
  { kind: 'flanger', beats: 16 }
]
export const TEMPO_RANGES: readonly TempoRange[] = [0.06, 0.1, 0.16, 1]

const DECKS: DeckId[] = [0, 1]
/** Used for loops and jumps when a track's tempo could not be found. */
const DEFAULT_BPM = 120
const SHORTEST_LOOP_BEATS = 1 / 16
const LONGEST_LOOP_BEATS = 64
/** After sync is turned off, the fader takes over again once it is this close to the current tempo. */
const PICKUP = 0.002
/** A jog nudge can move the beats apart by at most this share of real time. Anything faster was a jump. */
const FASTEST_NUDGE = 0.25
const JUMP_SLACK_SEC = 0.004
/** After lining up, how long to wait for the deck's reported position to catch up. */
const SETTLE_MS = 150
/** Beat FX ON held this long or more acts while held only; a shorter tap latches it on. */
export const FX_HOLD_MS = 400
/** Why sync could not be turned on. */
export type SyncProblem = 'no-beat' | 'other-empty' | 'other-no-beat'

export interface DeckPerformance {
  grid: BeatGrid | null
  hotCues: HotCues
  padMode: PadMode
  synced: boolean
  range: TempoRange
  /** 0 = top of the fader. Null until it first moves. */
  fader01: number | null
  shift: boolean
  /** Loop in has been pressed and loop out has not. */
  loopIn: number | null
  /** Pads held down, in the order they were pressed. */
  heldPads: ReadonlySet<number>
  /** Pads held down in any mode, so the screen can show the press. */
  pressedPads: ReadonlySet<number>
  /** The hot cue pad being held on a stopped deck (Gate when paused), or null. */
  gatePad: number | null
}
interface DeckInternal extends DeckPerformance {
  rate: number
  /** The fader is somewhere else than the tempo in use, until it is moved across it. */
  waiting: boolean
  heldPads: Set<number>
  pressedPads: Set<number>
  playing: boolean
  sentFx: string
}

const newDeck = (): DeckInternal => ({
  grid: null,
  hotCues: Array<HotCue | null>(PADS).fill(null),
  padMode: 'hotcue',
  synced: false,
  range: 0.1,
  fader01: null,
  shift: false,
  loopIn: null,
  gatePad: null,
  rate: 1,
  waiting: false,
  heldPads: new Set(),
  pressedPads: new Set(),
  playing: false,
  sentFx: ''
})

const other = (deck: DeckId): DeckId => (deck === 0 ? 1 : 0)
/** Nearest way round: turns any number of beats into -0.5 to 0.5. */
const nearest = (beats: number): number => beats - Math.round(beats)

export class Performance {
  /** A deck's hot cues changed and should be saved. */
  onHotCues: (deck: DeckId, cues: HotCues) => void = () => {}
  /** The beat grid was moved by this many beats, to be kept for the track. */
  onGridShifted: (deck: DeckId, grid: BeatGrid, beats: number) => void = () => {}

  /** Sync was asked for but cannot work. */
  onSyncProblem: (deck: DeckId, why: SyncProblem) => void = () => {}

  /** Build pads: arming builds before drops, and the drop marks. */
  readonly builds = new BuildControl((cmd) => this.send(cmd))

  readonly fx = { kind: 0, beats: 2, on: false, decks: [true, true] as [boolean, boolean] }
  smartFader = false
  smartCfx = false

  private readonly own: [DeckInternal, DeckInternal] = [newDeck(), newDeck()]
  private lead: DeckId | null = null
  private state: EngineState | null = null
  /** Each deck's real tempo in BPM when Smart Fader was switched on. */
  private smartFrom: [number, number] | null = null
  private lastCross = -1
  /** Beats between the synced deck and the one it follows: 0, plus any nudging since. Kept through jumps. */
  private held = 0
  private heldAt = 0
  private settleUntil = 0

  constructor(
    private readonly send: (cmd: EngineCommand) => void,
    private readonly mixer: MixerState
  ) {}

  get decks(): readonly [DeckPerformance, DeckPerformance] {
    return this.own
  }

  /**
   * The deck the other follows when it is synced. As in rekordbox, both decks can be synced: the
   * master keeps its own tempo and its fader still works. The first deck to play becomes master.
   * A master that is stopped hands over to the deck that is playing when it gets a new track or
   * Beat Sync is pressed on it, so the next track joins the mix.
   */
  get master(): DeckId | null {
    return this.lead
  }

  /** A new track is on the deck. */
  trackLoaded(deck: DeckId, grid: BeatGrid | null, hotCues: HotCues): void {
    const d = this.own[deck]
    d.grid = grid
    d.hotCues = hotCues.slice()
    d.loopIn = null
    this.stopSmartFader()
    if (grid === null) {
      for (const each of DECKS) {
        if (this.follows(each)) this.own[each].waiting = true
        this.own[each].synced = false
      }
      if (this.lead === deck) this.lead = null
    } else if (this.lead === deck && this.isPlaying(other(deck))) {
      // A new track joins the one that is playing, as it does in rekordbox.
      this.handOver(other(deck))
    }
    if (this.follows(deck)) this.matchTempo(deck)
    else if (this.follows(other(deck))) this.matchTempo(other(deck))
    this.updateFx()
  }

  onState(s: EngineState): void {
    this.state = s
    this.builds.onState(s)
    for (const deck of DECKS) {
      const started = s[deck].playing && !this.own[deck].playing
      this.own[deck].playing = s[deck].playing
      if (started && this.lead === null && this.own[deck].grid !== null) this.lead = deck
      if (started) this.alignBeats(this.follows(other(deck)) ? other(deck) : deck)
    }
    this.keepAligned()
  }

  /** Call whenever a knob, fader or headphone button changes. */
  mixerChanged(): void {
    this.updateFx()
    const x = this.mixer.positions.crossfader
    if (x !== this.lastCross) {
      this.lastCross = x
      this.blendTempo(x)
    }
  }

  setShift(deck: DeckId, down: boolean): void {
    this.own[deck].shift = down
  }

  // ---- tempo and sync ----

  bpm(deck: DeckId): number | null {
    const { grid, rate } = this.own[deck]
    return grid === null ? null : grid.bpm * rate
  }

  tempo(deck: DeckId, fader01: number): void {
    const d = this.own[deck]
    const before = d.fader01
    d.fader01 = fader01
    if (this.follows(deck) || this.smartFrom !== null) return
    const rate = faderToRate(fader01, d.range)
    if (d.waiting) {
      const was = before === null ? rate : faderToRate(before, d.range)
      const crossed = (was - d.rate) * (rate - d.rate) <= 0
      if (!crossed && Math.abs(rate - d.rate) > PICKUP) return
      d.waiting = false
    }
    this.setRate(deck, rate)
  }

  cycleRange(deck: DeckId): void {
    const d = this.own[deck]
    d.range = TEMPO_RANGES[(TEMPO_RANGES.indexOf(d.range) + 1) % TEMPO_RANGES.length]
    if (d.fader01 !== null && !this.follows(deck) && this.smartFrom === null) {
      d.waiting = false
      this.setRate(deck, faderToRate(d.fader01, d.range))
    }
  }

  toggleSync(deck: DeckId): void {
    const d = this.own[deck]
    const o = other(deck)
    this.stopSmartFader()
    if (d.synced) {
      if (this.follows(deck)) d.waiting = true
      d.synced = false
      return
    }
    if (d.grid === null) return this.onSyncProblem(deck, 'no-beat')
    const otherReady = this.own[o].grid !== null
    // A stopped master hands over to a deck that is playing, so syncing a new track follows the mix.
    if (this.lead === deck && !this.isPlaying(deck) && this.isPlaying(o) && otherReady)
      this.handOver(o)
    // Even on the master: with nothing to keep in time with, say so rather than light up.
    if (!otherReady)
      return this.onSyncProblem(deck, this.state?.[o].loaded ? 'other-no-beat' : 'other-empty')
    this.lead ??= o
    d.synced = true
    if (this.follows(deck)) {
      this.matchTempo(deck)
      this.alignBeats(deck)
    }
  }

  /**
   * Moves the beat grid, for when the beats were found between the kicks. Loops, jumps and Beat
   * Sync use the new grid at once.
   */
  shiftGrid(deck: DeckId, beats: number): void {
    const d = this.own[deck]
    if (d.grid === null) return this.onSyncProblem(deck, 'no-beat')
    d.grid = shiftGrid(d.grid, beats)
    this.onGridShifted(deck, d.grid, beats)
    if (this.follows(deck)) this.alignBeats(deck)
    else if (this.follows(other(deck))) this.alignBeats(other(deck))
  }

  /** The Master button: this deck leads, and the other follows it if synced. */
  setMaster(deck: DeckId): void {
    if (this.own[deck].grid === null) return this.onSyncProblem(deck, 'no-beat')
    if (this.lead === deck) return
    this.handOver(deck)
    const o = other(deck)
    if (this.follows(o)) {
      this.matchTempo(o)
      this.alignBeats(o)
    }
  }

  private handOver(deck: DeckId): void {
    // It was following, so its fader is not where its tempo is: pick the tempo up as usual.
    if (this.follows(deck)) this.own[deck].waiting = true
    this.lead = deck
  }

  /** True when this deck is synced to the other, which is master. */
  private follows(deck: DeckId): boolean {
    return this.own[deck].synced && this.lead !== null && this.lead !== deck
  }

  private follower(): DeckId | undefined {
    return DECKS.find((d) => this.follows(d))
  }

  private isPlaying(deck: DeckId): boolean {
    return this.state?.[deck].playing === true
  }

  private setRate(deck: DeckId, rate: number): void {
    this.own[deck].rate = rate
    this.send({ type: 'setRate', deck, rate })
    if (this.follows(other(deck))) this.matchTempo(other(deck))
  }

  /** How many of this track's beats go into one of `bpm`'s: 1, or 2 or a half when that is closer. */
  private beatRatio(deck: DeckId, bpm: number): number {
    const own = this.own[deck].grid?.bpm ?? bpm
    const distance = (k: number): number => Math.abs(Math.log((bpm * k) / own))
    return [1, 2, 0.5].reduce((best, k) => (distance(k) < distance(best) - 1e-9 ? k : best))
  }

  private matchTempo(deck: DeckId): void {
    const target = this.bpm(other(deck))
    const { grid } = this.own[deck]
    if (target === null || grid === null) return
    this.setRateTo(deck, target)
  }

  private setRateTo(deck: DeckId, bpm: number): void {
    const { grid } = this.own[deck]
    if (grid === null) return
    const rate = (bpm * this.beatRatio(deck, bpm)) / grid.bpm
    this.own[deck].rate = rate
    this.send({ type: 'setRate', deck, rate })
  }

  /** How far this deck's beats are behind the other's, in the other's beats. Null unless both are playing. */
  private beatsBehind(deck: DeckId): number | null {
    const s = this.state
    const mine = this.own[deck].grid
    const theirs = this.own[other(deck)].grid
    if (s === null || mine === null || theirs === null) return null
    if (!s[deck].playing || !s[other(deck)].playing) return null
    const myBeats =
      ((s[deck].positionSec - mine.firstBeatSec) * mine.bpm) / 60 / this.ratioNow(deck)
    const theirBeats = ((s[other(deck)].positionSec - theirs.firstBeatSec) * theirs.bpm) / 60
    return nearest(theirBeats - myBeats)
  }

  private ratioNow(deck: DeckId): number {
    return this.beatRatio(deck, this.bpm(other(deck)) ?? DEFAULT_BPM)
  }

  /**
   * Lines a synced deck's beats up with the other's, or `held` beats away from them.
   * Only while both play: there is nothing to line up otherwise.
   */
  private alignBeats(deck: DeckId, held = 0): void {
    if (!this.follows(deck) && this.smartFrom === null) return
    const behind = this.beatsBehind(deck)
    const { grid } = this.own[deck]
    if (behind === null || grid === null) return
    const beat = (this.ratioNow(deck) * 60) / grid.bpm
    let seconds = nearest(behind - held) * beat
    // There is nothing before the start of a track: go to the next beat instead.
    if ((this.state?.[deck].positionSec ?? 0) + seconds < 0) seconds += beat
    this.held = held
    this.settleUntil = Date.now() + SETTLE_MS
    this.send({ type: 'shift', deck, seconds })
  }

  /** Hot cues, scratching, seeking and short loops all throw the beats out. Puts them back straight after. */
  private keepAligned(): void {
    const deck = this.follower()
    const s = this.state
    const now = Date.now()
    if (deck === undefined || s === null || now < this.settleUntil) {
      this.heldAt = now
      return
    }
    const busy = DECKS.some((d) => s[d].scratching || (s[d].looping && !this.loopKeepsBeat(d)))
    const behind = busy ? null : this.beatsBehind(deck)
    if (behind === null) return
    const moved = nearest(behind - this.held)
    const beatSec = 60 / (this.bpm(other(deck)) ?? DEFAULT_BPM)
    const elapsed = Math.min(0.2, (now - this.heldAt) / 1000)
    this.heldAt = now
    if (Math.abs(moved) * beatSec > elapsed * FASTEST_NUDGE + JUMP_SLACK_SEC)
      this.alignBeats(deck, this.held)
    else this.held = behind
  }

  /** True when going round the loop lands on a beat of the other deck's again. */
  private loopKeepsBeat(deck: DeckId): boolean {
    const s = this.state?.[deck]
    if (s === undefined) return true
    const follower = this.follower() ?? deck
    const beats =
      (s.loopEndSec - s.loopStartSec) /
      this.beatSec(deck) /
      (deck === follower ? this.ratioNow(deck) : 1)
    return beats > 0.5 && Math.abs(beats - Math.round(beats)) < 0.01
  }

  // ---- hot cues, loops, jumps ----

  private beatSec(deck: DeckId): number {
    return 60 / (this.own[deck].grid?.bpm ?? DEFAULT_BPM)
  }

  /** While playing, presses land on the nearest beat. Stopped, exactly where the deck is. */
  private pressedAt(deck: DeckId): number {
    const s = this.state?.[deck]
    if (s === undefined) return 0
    const { grid } = this.own[deck]
    if (grid === null || !s.playing) return s.positionSec
    const beat = 60 / grid.bpm
    const at = grid.firstBeatSec + Math.round((s.positionSec - grid.firstBeatSec) / beat) * beat
    return at < 0 ? at + beat : at
  }

  private hasTrack(deck: DeckId): boolean {
    return this.state?.[deck].loaded === true
  }

  pad(deck: DeckId, mode: PadMode, index: number, down: boolean, shift = false): void {
    const d = this.own[deck]
    if (index < 0 || index >= PADS) return
    if (!down) {
      d.pressedPads.delete(index)
      if (d.heldPads.delete(index)) this.updateFx()
      if (d.gatePad === index) {
        d.gatePad = null
        this.send({ type: 'cueUp', deck })
      }
      return
    }
    this.setPadMode(deck, mode)
    d.pressedPads.add(index)
    if (!this.hasTrack(deck)) return
    if (mode === 'padfx') {
      // The last pad pressed wins; letting it go falls back to one still held.
      d.heldPads.delete(index)
      d.heldPads.add(index)
      this.updateFx()
    } else if (mode === 'beatjump') {
      this.send({ type: 'shift', deck, seconds: JUMP_BEATS[index] * this.beatSec(deck) })
    } else if (mode === 'build') {
      this.builds.press(deck, index, shift, this.state?.[deck].positionSec ?? 0)
    } else if (mode === 'beatloop') {
      if (this.activeLoopPad(deck) === index) this.send({ type: 'loopOff', deck })
      else this.startLoop(deck, LOOP_BEATS[index])
    } else if (shift) {
      this.clearHotCue(deck, index)
    } else {
      const at = d.hotCues[index]
      if (at === null) {
        d.hotCues[index] = { sec: this.pressedAt(deck), color: null, name: '' }
        this.onHotCues(deck, d.hotCues)
        return
      }
      // As rekordbox: playing, jump and keep playing, in time with the beat.
      // Stopped, play only while the pad is held and go back to the cue on release.
      const gate = this.state?.[deck].playing !== true
      if (gate) d.gatePad = index
      const { grid } = d
      this.send({
        type: 'hotCue',
        deck,
        seconds: at.sec,
        gate,
        ...(grid === null
          ? {}
          : { grid: { firstBeatSec: grid.firstBeatSec, beatSec: 60 / grid.bpm } })
      })
    }
  }

  clearHotCue(deck: DeckId, index: number): void {
    const d = this.own[deck]
    if (d.hotCues[index] === null) return
    d.hotCues[index] = null
    this.onHotCues(deck, d.hotCues)
  }

  setPadMode(deck: DeckId, mode: PadMode): void {
    const d = this.own[deck]
    if (d.padMode === mode) return
    d.padMode = mode
    d.heldPads.clear()
    d.pressedPads.clear()
    this.updateFx()
  }

  private startLoop(deck: DeckId, beats: number): void {
    const startSec = this.pressedAt(deck)
    this.send({ type: 'loop', deck, startSec, endSec: startSec + beats * this.beatSec(deck) })
  }

  /** Which beat loop pad matches the loop that is running, or -1. */
  activeLoopPad(deck: DeckId): number {
    const s = this.state?.[deck]
    if (s === undefined || !s.looping) return -1
    const beats = (s.loopEndSec - s.loopStartSec) / this.beatSec(deck)
    return LOOP_BEATS.findIndex((b) => Math.abs(b / beats - 1) < 0.01)
  }

  loopIn(deck: DeckId): void {
    if (this.hasTrack(deck)) this.own[deck].loopIn = this.pressedAt(deck)
  }

  loopOut(deck: DeckId): void {
    const d = this.own[deck]
    if (d.loopIn === null) return
    const endSec = this.pressedAt(deck)
    if (endSec <= d.loopIn) return
    this.send({ type: 'loop', deck, startSec: d.loopIn, endSec })
    d.loopIn = null
  }

  /** 4 BEAT/EXIT: leave the loop that is running, or start one four beats long. */
  loopToggle(deck: DeckId): void {
    if (!this.hasTrack(deck)) return
    if (this.state?.[deck].looping) this.send({ type: 'loopOff', deck })
    else this.startLoop(deck, 4)
  }

  loopScale(deck: DeckId, by: 0.5 | 2): void {
    const s = this.state?.[deck]
    if (s === undefined || !s.looping) return
    const length = (s.loopEndSec - s.loopStartSec) * by
    const beats = length / this.beatSec(deck)
    if (beats < SHORTEST_LOOP_BEATS * 0.99 || beats > LONGEST_LOOP_BEATS * 1.01) return
    this.send({ type: 'loop', deck, startSec: s.loopStartSec, endSec: s.loopStartSec + length })
  }

  // ---- effects ----

  fxToggle(): void {
    this.fx.on = !this.fx.on
    this.fxHeldSince = null
    this.updateFx()
  }
  /**
   * The BEAT FX ON/OFF button. A tap turns the effect on and leaves it on (a tap turns it off).
   * Held for FX_HOLD_MS or more, it is on only while held: let go and it stops.
   */
  fxPress(down: boolean, now = Date.now()): void {
    if (down) {
      this.fx.on = !this.fx.on
      this.fxHeldSince = this.fx.on ? now : null
    } else {
      const held = this.fxHeldSince
      this.fxHeldSince = null
      if (held === null || now - held < FX_HOLD_MS) return
      this.fx.on = false
    }
    this.updateFx()
  }
  private fxHeldSince: number | null = null
  fxSelect(step: 1 | -1): void {
    this.fx.kind = (this.fx.kind + step + FX_KINDS.length) % FX_KINDS.length
    this.updateFx()
  }
  fxBeats(step: 1 | -1): void {
    this.fx.beats = Math.min(FX_BEATS.length - 1, Math.max(0, this.fx.beats + step))
    this.updateFx()
  }
  fxDeck(deck: DeckId, on: boolean): void {
    this.fx.decks[deck] = on
    this.updateFx()
  }
  /** The on-screen channel switch: 1, then 2, then both. */
  fxCycleDecks(): void {
    const [a, b] = this.fx.decks
    this.fx.decks = a && b ? [true, false] : a ? [false, true] : [true, true]
    this.updateFx()
  }

  toggleSmartCfx(): void {
    this.smartCfx = !this.smartCfx
    this.updateFx()
  }

  /** A held pad wins over Beat FX, which wins over Smart CFX. */
  private fxFor(deck: DeckId): Pick<FxSetting, 'kind' | 'beats' | 'depth'> {
    const p = this.mixer.positions
    const held = [...this.own[deck].heldPads].at(-1)
    if (held !== undefined) return { ...PAD_FX[held], depth: 0.7 }
    if (this.fx.on && this.fx.decks[deck]) {
      return { kind: FX_KINDS[this.fx.kind], beats: FX_BEATS[this.fx.beats], depth: p.fxDepth }
    }
    const turn = Math.abs(fromCentre(p.channels[deck].filter))
    if (this.smartCfx && turn > 0) return { kind: 'echo', beats: 0.5, depth: turn * 0.6 }
    return { kind: null, beats: 1, depth: 0 }
  }

  private updateFx(): void {
    for (const deck of DECKS) {
      const { grid } = this.own[deck]
      const wanted = this.fxFor(deck)
      const key = JSON.stringify([wanted, grid])
      if (key === this.own[deck].sentFx) continue
      this.own[deck].sentFx = key
      this.lastDepth[deck] = wanted.kind === null ? this.lastDepth[deck] : wanted.depth
      this.send({
        type: 'fx',
        deck,
        // Turned off, the tail keeps the loudness it had.
        fx: {
          ...wanted,
          depth: this.lastDepth[deck],
          bpm: grid?.bpm ?? 0,
          firstBeatSec: grid?.firstBeatSec ?? 0
        }
      })
    }
  }
  private readonly lastDepth = [0, 0]

  // ---- Smart Fader ----

  /** The crossfader also glides the tempo from one track's to the other's, and swaps the bass. */
  toggleSmartFader(): void {
    if (this.smartFader) {
      this.stopSmartFader()
      return
    }
    const a = this.bpm(0)
    const b = this.bpm(1)
    if (a === null || b === null) return
    const x = this.mixer.positions.crossfader
    this.smartFader = true
    this.smartFrom = [a, b]
    for (const deck of DECKS) this.own[deck].synced = false
    this.mixer.setSmartFader(true)
    this.blendTempo(x)
    // The deck that is less heard moves to fit the other.
    this.alignBeats(x < 0.5 ? 1 : 0)
  }

  private stopSmartFader(): void {
    if (!this.smartFader) return
    this.smartFader = false
    this.smartFrom = null
    for (const deck of DECKS) this.own[deck].waiting = true
    this.mixer.setSmartFader(false)
  }

  private blendTempo(x: number): void {
    if (this.smartFrom === null) return
    const [a, b] = this.smartFrom
    // Compare like with like: 87 and 174 BPM are the same beat.
    const near = [b, b * 2, b / 2].reduce((best, c) =>
      Math.abs(Math.log(c / a)) < Math.abs(Math.log(best / a)) ? c : best
    )
    const bpm = a + (near - a) * x
    for (const deck of DECKS) this.setRateTo(deck, bpm)
  }
}
