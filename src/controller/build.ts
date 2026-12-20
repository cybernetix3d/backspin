// Build pads: arm a build that the audio engine starts by itself the right number of bars before
// the next drop and cuts on the drop. This picks the drop, sends the commands, and keeps the
// DJ's drop marks. The sound is made in the engine.
import { BEATS_PER_BAR, type BeatGrid } from '../audio/beatgrid'
import { BUILD_PADS, type BuildRecipe } from '../shared/build'
import type { DeckId, EngineCommand, EngineState } from '../shared/types'

/** A place a drop may be, and whether the DJ put it there. */
export interface DropFlag {
  sec: number
  marked: boolean
}

/** What is kept for a track: the DJ's own drop marks (where they were put) and the found drops they threw out. */
export interface SavedDrops {
  marks: number[]
  rejected: number[]
}

export interface BuildView {
  drops: DropFlag[]
  armed: { pad: number; startSec: number; dropSec: number; recipe: BuildRecipe } | null
  /** The armed build has started playing. */
  building: boolean
}

interface DeckBuild {
  grid: BeatGrid | null
  found: number[]
  marks: number[]
  rejected: number[]
  armed: BuildView['armed']
  building: boolean
}

const newDeck = (): DeckBuild => ({
  grid: null, found: [], marks: [], rejected: [], armed: null, building: false
})
const DECKS: readonly DeckId[] = [0, 1]
/** A found drop this close to a mark, in bars, is the same drop. */
const MARK_BARS = 4
/** Two drops this close, in seconds, are the same one. */
const SAME_SEC = 1e-6

const barSec = (grid: BeatGrid): number => (BEATS_PER_BAR * 60) / grid.bpm
const sorted = (xs: number[]): number[] => xs.slice().sort((a, b) => a - b)

export class BuildControl {
  /** A build was asked for but there is no drop ahead to build to. */
  onNoDrop: (deck: DeckId) => void = () => {}
  /** A deck's drop marks changed and should be saved. */
  onSaved: (deck: DeckId, saved: SavedDrops) => void = () => {}

  private readonly own: [DeckBuild, DeckBuild] = [newDeck(), newDeck()]
  private bank = BUILD_PADS
  version = 0

  constructor(private readonly send: (cmd: EngineCommand) => void) {}

  get recipes(): readonly BuildRecipe[] {
    return this.bank
  }

  /** Replace a program for both decks. Already armed builds keep their original recipe. */
  setRecipe(pad: number, recipe: BuildRecipe): void {
    if (this.bank[pad] === undefined) return
    const next = this.bank.slice()
    next[pad] = structuredClone(recipe)
    this.bank = next
    this.version++
  }

  /** A new track is on the deck. An armed build is dropped. */
  setTrack(deck: DeckId, grid: BeatGrid | null, found: number[], saved: SavedDrops): void {
    const d = this.own[deck]
    if (d.armed !== null) this.send({ type: 'buildOff', deck, soft: false })
    d.armed = null
    d.building = false
    d.grid = grid
    d.found = sorted(found)
    d.marks = sorted(saved.marks)
    d.rejected = saved.rejected.slice()
  }

  /**
   * The drops were found again, after the beat grid was moved. Marks are kept where they were
   * put and show on the nearest beat of the new grid, so shifting there and back puts them back.
   */
  setFound(deck: DeckId, grid: BeatGrid | null, found: number[]): void {
    const d = this.own[deck]
    d.grid = grid
    d.found = sorted(found)
    // The drop it aims at may no longer be a drop, or sit on a beat.
    if (d.armed !== null && !this.isFlag(d, d.armed.dropSec)) {
      this.send({ type: 'buildOff', deck, soft: true })
      d.armed = null
      d.building = false
    }
  }

  press(deck: DeckId, pad: number, shift: boolean, positionSec: number): void {
    const d = this.own[deck]
    if (shift) return this.mark(deck, positionSec)
    const recipe = this.bank[pad]
    if (recipe === undefined) return
    if (d.armed?.pad === pad) {
      this.send({ type: 'buildOff', deck, soft: true })
      d.armed = null
      d.building = false
      return
    }
    // Just after the drop the engine has cut, but may not have said so yet: build to the next one.
    const armedSec = d.armed !== null && d.armed.dropSec > positionSec ? d.armed.dropSec : null
    const dropSec = armedSec ?? this.nextDrop(d, positionSec)
    if (d.grid === null || dropSec === null) return this.onNoDrop(deck)
    this.arm(deck, pad, dropSec, positionSec, recipe)
  }

  /** Sends the build for `pad` aimed at the drop at `dropSec`. Needs a grid. */
  private arm(
    deck: DeckId,
    pad: number,
    dropSec: number,
    positionSec: number,
    recipe: BuildRecipe
  ): void {
    const d = this.own[deck]
    const grid = d.grid
    if (grid === null) return
    const startSec = dropSec - (recipe.bars * BEATS_PER_BAR * 60) / grid.bpm
    this.send({
      type: 'build',
      deck,
      recipe,
      startSec,
      dropSec,
      grid: { firstBeatSec: grid.firstBeatSec, bpm: grid.bpm }
    })
    d.armed = { pad, startSec, dropSec, recipe }
    d.building = positionSec >= startSec
  }

  onState(s: EngineState): void {
    for (const deck of DECKS) {
      const d = this.own[deck]
      if (d.armed === null) continue
      const at = s[deck].positionSec
      // The engine has already cut and gone idle.
      if (at >= d.armed.dropSec) {
        d.armed = null
        d.building = false
      } else d.building = at >= d.armed.startSec
    }
  }

  view(deck: DeckId): BuildView {
    const d = this.own[deck]
    return { drops: this.flags(d), armed: d.armed, building: d.building }
  }

  /** Blink the waiting pad twice a second, then keep it lit until the drop. */
  litPad(deck: DeckId, nowMs: number): number {
    const { armed, building } = this.own[deck]
    if (armed === null || (!building && nowMs % 500 >= 250)) return -1
    return armed.pad
  }

  /** The DJ's marks on the nearest beat, and the found drops that are not thrown out and not near a mark. */
  private flags(d: DeckBuild): DropFlag[] {
    const near = d.grid === null ? 0 : MARK_BARS * barSec(d.grid)
    // Found again after a grid shift, a thrown-out drop may sit a few beats away: still thrown out.
    const same = d.grid === null ? 0 : barSec(d.grid)
    const marks = this.shownMarks(d)
    const kept = d.found.filter(
      (sec) =>
        !d.rejected.some((r) => Math.abs(r - sec) <= same) &&
        !marks.some((m) => Math.abs(m - sec) < near)
    )
    return [
      ...marks.map((sec) => ({ sec, marked: true })),
      ...kept.map((sec) => ({ sec, marked: false }))
    ].sort((a, b) => a.sec - b.sec)
  }

  /** Where the marks show: each on the nearest beat of the grid as it is now, once. */
  private shownMarks(d: DeckBuild): number[] {
    const grid = d.grid
    if (grid === null) return d.marks
    return [...new Set(d.marks.map((sec) => this.nearestBeat(grid, sec)))]
  }

  private isFlag(d: DeckBuild, sec: number): boolean {
    return this.flags(d).some((f) => Math.abs(f.sec - sec) < SAME_SEC)
  }

  /** The first drop at least half a bar ahead. */
  private nextDrop(d: DeckBuild, positionSec: number): number | null {
    if (d.grid === null) return null
    const from = positionSec + barSec(d.grid) / 2
    return this.flags(d).find((f) => f.sec >= from)?.sec ?? null
  }

  /** Takes away the flag near the position, or puts a mark on the nearest beat. */
  private mark(deck: DeckId, positionSec: number): void {
    const d = this.own[deck]
    const grid = d.grid
    if (grid === null) return
    const half = barSec(grid) / 2
    const flag = this.flags(d).find((f) => Math.abs(f.sec - positionSec) <= half)
    if (flag === undefined) {
      d.marks = sorted([...d.marks, this.nearestBeat(grid, positionSec)])
    } else if (flag.marked) {
      d.marks = d.marks.filter((m) => Math.abs(this.nearestBeat(grid, m) - flag.sec) >= SAME_SEC)
    } else {
      d.rejected.push(flag.sec)
    }
    this.onSaved(deck, this.saved(d))
    if (d.armed !== null && !this.isFlag(d, d.armed.dropSec)) this.reaim(deck, positionSec)
  }

  /**
   * The drop the armed build aims at was taken away. Build to another drop close to it
   * (within a mark's reach, and far enough ahead), or back the build away.
   */
  private reaim(deck: DeckId, positionSec: number): void {
    const d = this.own[deck]
    const armed = d.armed
    if (armed === null || d.grid === null) return
    const bar = barSec(d.grid)
    let best: number | null = null
    for (const f of this.flags(d)) {
      const away = Math.abs(f.sec - armed.dropSec)
      if (away >= MARK_BARS * bar || f.sec < positionSec + bar / 2) continue
      if (best === null || away < Math.abs(best - armed.dropSec)) best = f.sec
    }
    if (best !== null) return this.arm(deck, armed.pad, best, positionSec, armed.recipe)
    this.send({ type: 'buildOff', deck, soft: true })
    d.armed = null
    d.building = false
  }

  /** Drops sit on beats, not bars: the grid's bar lines may be a beat or two off the music. */
  private nearestBeat(grid: BeatGrid, sec: number): number {
    const beat = 60 / grid.bpm
    return grid.firstBeatSec + Math.round((sec - grid.firstBeatSec) / beat) * beat
  }

  private saved(d: DeckBuild): SavedDrops {
    return { marks: d.marks.slice(), rejected: d.rejected.slice() }
  }
}
