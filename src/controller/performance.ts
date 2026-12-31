// What the decks' performance controls do: tempo and Beat Sync, hot cues, loops,
// beat jump, pads, Beat FX and the two Smart buttons. The controller and the
// on-screen buttons both come through here, so they always behave the same.
import { faderToRate, type TempoRange } from '../audio/core/tempo'
import { beatRatio, shiftGrid, type BeatGrid } from '../audio/beatgrid'
import { mergeMixCues } from '../audio/mixCues'
import { fromCentre } from '../audio/core/curves'
import { FX_BEATS, FX_KINDS, type FxKind, type FxSetting } from '../shared/fx'
import type { DeckId, EngineCommand, EngineState, HotCue, MemoryCue } from '../shared/types'
import { BuildControl } from './build'
import type { MixerState } from './mixer'

export type PadMode =
  'hotcue' | 'padfx' | 'beatjump' | 'sampler' | 'build' | 'padfx2' | 'beatloop' | 'keyshift'
export type HotCues = (HotCue | null)[]

/**
 * The FLX4's four pad mode buttons, each with the mode it gives with SHIFT held. Our BUILD
 * mode takes the place of the FLX4's KEYBOARD (2026-12-17, Tim chose this).
 */
export const MODE_KEYS: readonly (readonly [PadMode, PadMode])[] = [
  ['hotcue', 'build'],
  ['padfx', 'padfx2'],
  ['beatjump', 'beatloop'],
  ['sampler', 'keyshift']
]

export const PADS = 8
export const JUMP_BEATS: readonly number[] = [-1, 1, -2, 2, -4, 4, -8, 8]
export const LOOP_BEATS: readonly number[] = [0.25, 0.5, 1, 2, 4, 8, 16, 32]
/** Semitones each KEY SHIFT pad moves the key by: up along the top row, down along the bottom. */
export const KEY_SHIFTS: readonly number[] = [1, 2, 3, 4, -1, -2, -3, -4]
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
/** BUILD (SHIFT + HOT CUE) holds the extra FX. PAD FX 2 runs programmed builds. */
export const BUILD_FX: readonly { kind: FxKind; beats: number }[] = [
  { kind: 'roll', beats: 0.125 },
  { kind: 'roll', beats: 0.25 },
  { kind: 'roll', beats: 0.5 },
  { kind: 'roll', beats: 1 },
  { kind: 'brake', beats: 1 },
  { kind: 'brake', beats: 4 },
  { kind: 'trans', beats: 0.125 },
  { kind: 'echo', beats: 2 }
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
/** A shift restarts the audio ramp. Leave differences below a tenth of a millisecond alone. */
const MIN_SHIFT_SEC = 0.0001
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
  /** SHIFT was clicked on screen: it stays on for the next pad or mode key, then lets go. */
  shiftLatched: boolean
  /** Pads held down, in the order they were pressed. */
  heldPads: ReadonlySet<number>
  /** Pads held down in any mode, so the screen can show the press. */
  pressedPads: ReadonlySet<number>
  /** The hot cue pad being held on a stopped deck (Gate when paused), or null. */
  gatePad: number | null
  /** The track's memory cues and saved loops, earliest first. */
  memoryCues: readonly MemoryCue[]
  /** Key lock (master tempo): the tempo changes without the key moving. */
  keyLock: boolean
  /** Semitones the key is moved by, -12 to 12. */
  keyShift: number
  /** Playback speed asked for: 1 = normal. */
  rate: number
}
interface DeckInternal extends DeckPerformance {
  /** SHIFT held on the controller. `shift` is this or the on-screen latch. */
  shiftHeld: boolean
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
  shiftHeld: false,
  shiftLatched: false,
  loopIn: null,
  gatePad: null,
  memoryCues: [],
  keyLock: false,
  keyShift: 0,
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
  /** A deck's memory cues changed and should be saved. */
  onMemoryCues: (deck: DeckId, cues: readonly MemoryCue[]) => void = () => {}
  /** The beat grid was moved by this many beats, to be kept for the track. */
  onGridShifted: (deck: DeckId, grid: BeatGrid, beats: number) => void = () => {}

  /** Sync was asked for but cannot work. */
  onSyncProblem: (deck: DeckId, why: SyncProblem) => void = () => {}

  /** Build pads: arming builds before drops, and the drop marks. */
  readonly builds = new BuildControl((cmd) => this.send(cmd))

  readonly fx = { kind: 0, beats: 2, on: false, decks: [true, true] as [boolean, boolean] }
  smartFader = false
  smartCfx = false
  /**
   * Quantize, as in rekordbox: on, hot cues, memory cues, loops and samples land on the
   * beat; off, they happen exactly where and when they are pressed.
   */
  quantize = true

  setQuantize(on: boolean): void {
    this.quantize = on
  }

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
  private pendingAlignment: DeckId | undefined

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
    // Key shift belongs to the track that was playing; key lock is the deck's own setting.
    if (d.keyShift !== 0) this.setKeyShift(deck, 0)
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
    let started: DeckId | undefined
    for (const deck of DECKS) {
      if (s[deck].playing && !this.own[deck].playing) {
        started = deck
        if (this.lead === null && this.own[deck].grid !== null) this.lead = deck
      }
      this.own[deck].playing = s[deck].playing
    }
    // Both decks may have started in one report. Only apply the relative shift once.
    if (started !== undefined) this.alignBeats(this.follower() ?? started)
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

  /** SHIFT on the controller, held or let go. */
  setShift(deck: DeckId, down: boolean): void {
    const d = this.own[deck]
    d.shiftHeld = down
    d.shift = down || d.shiftLatched
  }

  /**
   * The on-screen SHIFT key. A mouse cannot hold SHIFT and press a pad at once, so a click
   * turns it on for the next pad or mode key (as a phone keyboard's shift does), and a
   * second click turns it off again.
   */
  toggleShiftLatch(deck: DeckId): void {
    const d = this.own[deck]
    d.shiftLatched = !d.shiftLatched
    d.shift = d.shiftHeld || d.shiftLatched
  }

  private releaseShiftLatch(deck: DeckId): void {
    const d = this.own[deck]
    if (!d.shiftLatched) return
    d.shiftLatched = false
    d.shift = d.shiftHeld
  }

  // ---- key ----

  toggleKeyLock(deck: DeckId): void {
    const d = this.own[deck]
    d.keyLock = !d.keyLock
    this.send({ type: 'keyLock', deck, on: d.keyLock })
  }

  setKeyShift(deck: DeckId, semitones: number): void {
    const d = this.own[deck]
    d.keyShift = Math.max(-12, Math.min(12, Math.round(semitones)))
    this.send({ type: 'keyShift', deck, semitones: d.keyShift })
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

  /**
   * Plays at a typed tempo, such as 125. A deck that is following the master sets the
   * master's tempo instead, and keeps following it. The tempo range widens if it has to,
   * and the fader moves to match. Returns the deck that changed, or null without a beat grid.
   */
  setBpm(deck: DeckId, bpm: number): DeckId | null {
    const target = this.follows(deck) ? other(deck) : deck
    const d = this.own[target]
    if (d.grid === null || !Number.isFinite(bpm) || bpm <= 0) return null
    this.stopSmartFader()
    const rate = Math.max(0.1, Math.min(2, bpm / d.grid.bpm))
    const shift = Math.abs(rate - 1)
    d.range = TEMPO_RANGES.find((r) => shift <= r + 1e-9) ?? 1
    d.fader01 = Math.min(1, Math.max(0, (rate - 1) / (2 * d.range) + 0.5))
    d.waiting = false
    this.setRate(target, rate)
    return target
  }

  /** Auto mix sets a deck's speed. The tempo fader takes over again once it is moved across it. */
  easeRate(deck: DeckId, rate: number): void {
    if (this.follows(deck)) return
    this.own[deck].waiting = true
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
    return beatRatio(this.own[deck].grid?.bpm ?? bpm, bpm)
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

  private alignmentBlocked(s: EngineState, follower: DeckId): boolean {
    return DECKS.some((d) => s[d].scratching || (s[d].looping && !this.loopKeepsBeat(d, follower)))
  }

  /**
   * Lines a synced deck's beats up with the other's, or `held` beats away from them.
   * Only while both play: there is nothing to line up otherwise.
   */
  private alignBeats(deck: DeckId, held = 0): void {
    if (!this.follows(deck) && this.smartFrom === null) return
    this.pendingAlignment = undefined
    const behind = this.beatsBehind(deck)
    const { grid } = this.own[deck]
    if (behind === null || grid === null || this.state === null) return
    this.held = held
    if (this.alignmentBlocked(this.state, deck)) {
      this.pendingAlignment = deck
      return
    }
    const beat = (this.ratioNow(deck) * 60) / grid.bpm
    const seconds = nearest(behind - held) * beat
    if (Math.abs(seconds) < MIN_SHIFT_SEC) return
    this.settleUntil = Date.now() + SETTLE_MS
    this.send({ type: 'shift', deck, seconds, syncBeatSec: beat })
  }

  /** Hot cues, scratching, seeking and short loops all throw the beats out. Puts them back straight after. */
  private keepAligned(): void {
    // Smart Fader aligns once. Beat Sync continues to follow after that.
    const deck = this.follower() ?? (this.smartFader ? this.pendingAlignment : undefined)
    const s = this.state
    const now = Date.now()
    if (deck === undefined || s === null) return
    if (this.alignmentBlocked(s, deck)) {
      // A short scratch can leave only a few ms of drift. Do not mistake it for a jog nudge.
      this.pendingAlignment = deck
      return
    }
    if (now < this.settleUntil) {
      this.heldAt = now
      return
    }
    if (this.pendingAlignment === deck) return this.alignBeats(deck, this.held)
    const behind = this.beatsBehind(deck)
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
  private loopKeepsBeat(deck: DeckId, follower: DeckId): boolean {
    const s = this.state?.[deck]
    if (s === undefined) return true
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
    if (grid === null || !s.playing || !this.quantize) return s.positionSec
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
    // The on-screen SHIFT counts too, whichever way the pad was pressed; it lets go here.
    shift ||= d.shift
    this.setPadMode(deck, mode)
    d.pressedPads.add(index)
    if (mode !== 'sampler' && !this.hasTrack(deck)) return
    if (mode === 'padfx' || mode === 'build') {
      // The last pad pressed wins; letting it go falls back to one still held.
      d.heldPads.delete(index)
      d.heldPads.add(index)
      this.updateFx()
    } else if (mode === 'keyshift') {
      // The lit pad, or any pad with SHIFT, puts the key back.
      const n = KEY_SHIFTS[index]
      this.setKeyShift(deck, shift || d.keyShift === n ? 0 : n)
    } else if (mode === 'sampler') {
      if (shift) this.send({ type: 'sampleStop', slot: index })
      else this.send({ type: 'samplePlay', slot: index, ...this.samplerGrid(deck) })
    } else if (mode === 'beatjump') {
      this.send({ type: 'shift', deck, seconds: JUMP_BEATS[index] * this.beatSec(deck) })
    } else if (mode === 'padfx2') {
      this.builds.press(deck, index, shift, this.state?.[deck].positionSec ?? 0)
    } else if (mode === 'beatloop') {
      if (this.activeLoopPad(deck) === index) this.send({ type: 'loopOff', deck })
      else this.startLoop(deck, LOOP_BEATS[index])
    } else if (shift) {
      this.clearHotCue(deck, index)
    } else {
      const at = d.hotCues[index]
      if (at === null) {
        this.addHotCue(deck, index)
        return
      }
      // As rekordbox: playing, jump and keep playing, in time with the beat.
      // Stopped, play only while the pad is held and go back to the cue on release.
      const gate = this.state?.[deck].playing !== true
      if (gate) d.gatePad = index
      this.send({ type: 'hotCue', deck, seconds: at.sec, gate, ...this.jumpGrid(deck) })
    }
  }

  /** Publish a fresh list so the editor also sees changes made with a hardware pad. */
  private changeHotCue(deck: DeckId, index: number, cue: HotCue | null): void {
    const d = this.own[deck]
    d.hotCues = d.hotCues.map((old, i) => (i === index ? cue : old))
    this.onHotCues(deck, d.hotCues)
  }

  /** The editor can set a free pad without changing the current pad mode or firing it. */
  addHotCue(deck: DeckId, index: number, suggestion?: HotCue): void {
    if (!this.hasTrack(deck) || this.own[deck].hotCues[index] !== null) return
    const cue = suggestion ?? { sec: this.pressedAt(deck), name: '', color: null }
    if (!(cue.sec >= 0 && cue.sec < (this.state?.[deck].durationSec ?? 0))) return
    this.changeHotCue(deck, index, cue)
  }

  /** Commit a set of mix points as one edit, keeping any pads just set on the controller. */
  addMixCues(deck: DeckId, suggestions: HotCue[]): void {
    const s = this.state?.[deck]
    if (!s?.loaded || !suggestions.every((cue) => cue.sec >= 0 && cue.sec < s.durationSec)) return
    const d = this.own[deck]
    const cues = mergeMixCues(d.hotCues, suggestions)
    if (cues.every((cue, i) => cue === d.hotCues[i])) return
    d.hotCues = cues
    this.onHotCues(deck, cues)
  }

  renameHotCue(deck: DeckId, index: number, name: string): void {
    const cue = this.own[deck].hotCues[index]
    if (cue != null) this.changeHotCue(deck, index, { ...cue, name: name.trim() })
  }

  clearHotCue(deck: DeckId, index: number): void {
    if (this.own[deck].hotCues[index] != null) this.changeHotCue(deck, index, null)
  }

  /** Jump from the cue list without simulating a pad press (which SHIFT would clear). */
  goToHotCue(deck: DeckId, index: number): void {
    const cue = this.own[deck].hotCues[index]
    if (cue != null && this.hasTrack(deck)) this.jumpToCue(deck, cue.sec)
  }

  private jumpToCue(deck: DeckId, seconds: number): void {
    if (this.state?.[deck].playing)
      this.send({ type: 'hotCue', deck, seconds, ...this.jumpGrid(deck) })
    else this.send({ type: 'setCue', deck, seconds })
  }

  /** On a playing deck with a beat grid, samples start on its next beat. */
  private samplerGrid(deck: DeckId): {
    grid?: { deck: DeckId; firstBeatSec: number; beatSec: number }
  } {
    const { grid } = this.own[deck]
    if (grid === null || !this.quantize || this.state?.[deck].playing !== true) return {}
    return { grid: { deck, firstBeatSec: grid.firstBeatSec, beatSec: this.beatSec(deck) } }
  }

  // ---- memory cues ----

  /** The memory cues that go with the track just loaded. */
  setMemoryCues(deck: DeckId, cues: readonly MemoryCue[]): void {
    this.own[deck].memoryCues = [...cues].sort((x, y) => x.sec - y.sec)
  }

  /**
   * The MEMORY button: marks the place the deck is at (on the beat while playing, as hot
   * cues are), or saves the loop that is playing. Returns the new cue's place in the list,
   * or -1 if one was already there.
   */
  addMemoryCue(deck: DeckId): number {
    const s = this.state?.[deck]
    if (s === undefined || !s.loaded) return -1
    const cue: MemoryCue = s.looping
      ? { sec: s.loopStartSec, endSec: s.loopEndSec, name: '' }
      : { sec: this.pressedAt(deck), endSec: null, name: '' }
    const d = this.own[deck]
    const near = d.memoryCues.findIndex(
      (c) => Math.abs(c.sec - cue.sec) < 0.02 && (c.endSec === null) === (cue.endSec === null)
    )
    if (near >= 0) return -1
    this.setMemoryCues(deck, [...d.memoryCues, cue])
    this.onMemoryCues(deck, d.memoryCues)
    return d.memoryCues.indexOf(cue)
  }

  /** CALL: goes to the memory cue before or after where the deck is. */
  callMemoryCue(deck: DeckId, direction: -1 | 1): void {
    const s = this.state?.[deck]
    if (s === undefined) return
    const list = this.own[deck].memoryCues
    // A little slack, so CALL back from just past a cue goes to the one before it.
    const at = s.positionSec + (direction < 0 ? -0.25 : 0.05)
    const index =
      direction > 0 ? list.findIndex((c) => c.sec > at) : list.findLastIndex((c) => c.sec < at)
    if (index >= 0) this.goToMemoryCue(deck, index)
  }

  /**
   * Goes to a memory cue. A stopped deck moves there and makes it its cue point, as a CDJ
   * does; a playing one jumps there in time with the beat and keeps playing. A saved loop
   * starts looping.
   */
  goToMemoryCue(deck: DeckId, index: number): void {
    const cue = this.own[deck].memoryCues[index]
    if (cue === undefined || !this.hasTrack(deck)) return
    this.jumpToCue(deck, cue.sec)
    if (cue.endSec !== null) {
      this.send({ type: 'loop', deck, startSec: cue.sec, endSec: cue.endSec })
    }
  }

  removeMemoryCue(deck: DeckId, index: number): void {
    const d = this.own[deck]
    if (d.memoryCues[index] === undefined) return
    this.setMemoryCues(
      deck,
      d.memoryCues.filter((_, i) => i !== index)
    )
    this.onMemoryCues(deck, d.memoryCues)
  }

  renameMemoryCue(deck: DeckId, index: number, name: string): void {
    const d = this.own[deck]
    const cue = d.memoryCues[index]
    if (cue === undefined) return
    this.setMemoryCues(
      deck,
      d.memoryCues.map((c, i) => (i === index ? { ...c, name: name.trim() } : c))
    )
    this.onMemoryCues(deck, d.memoryCues)
  }

  /** Lets a jump keep the deck's place in the beat, when it has a grid. */
  private jumpGrid(deck: DeckId): { grid?: { firstBeatSec: number; beatSec: number } } {
    const { grid } = this.own[deck]
    if (grid === null || !this.quantize) return {}
    return { grid: { firstBeatSec: grid.firstBeatSec, beatSec: 60 / grid.bpm } }
  }

  setPadMode(deck: DeckId, mode: PadMode): void {
    const d = this.own[deck]
    this.releaseShiftLatch(deck)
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
    const d = this.own[deck]
    const held = [...d.heldPads].at(-1)
    if (held !== undefined) {
      return { ...(d.padMode === 'build' ? BUILD_FX : PAD_FX)[held], depth: 0.7 }
    }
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
