// Tempo fixes from the library's right-click menu: a BPM pushed into a range, a BPM typed
// or tapped in, and the grid that goes with each.
import { barStart, type BeatGrid } from '../../audio/beatgrid'
import type { OwnGrid } from '../../shared/library'

/** Lowest and highest BPM, both allowed. */
export type BpmRange = readonly [number, number]

export const BPM_RANGES: readonly BpmRange[] = [
  [70, 140],
  [88, 175],
  [100, 200]
]

/** Typed or tapped tempos outside this are refused. */
export const MIN_BPM = 30
export const MAX_BPM = 300

/** The tempo doubled or halved until it is in the range. Analysis often finds half or double. */
export function foldBpm(bpm: number, [low, high]: BpmRange): number {
  if (!(bpm > 0)) return bpm
  let out = bpm
  while (out < low && out * 2 <= high) out *= 2
  while (out > high && out / 2 >= low) out /= 2
  return out
}

/** Where the first beat falls at or after the start, counting from the bar start. */
function firstBeat(bar: number, bpm: number): number {
  const beat = 60 / bpm
  return ((bar % beat) + beat) % beat
}

/** A grid with its tempo pushed into the range. Bars still start where they did. */
export function foldGrid(grid: BeatGrid, range: BpmRange): BeatGrid {
  const bpm = foldBpm(grid.bpm, range)
  if (bpm === grid.bpm) return grid
  const bar = barStart(grid)
  return { bpm, firstBeatSec: firstBeat(bar, bpm), firstBarSec: bar }
}

/**
 * The grid at a new tempo, keeping its first beat where it is. Bars start the same number of
 * beats after the first beat as before.
 */
export function respaceGrid(grid: BeatGrid, bpm: number): BeatGrid {
  const first = grid.firstBeatSec
  const beats = Math.round((barStart(grid) - first) / (60 / grid.bpm))
  return { bpm, firstBeatSec: first, firstBarSec: first + (beats * 60) / bpm }
}

export function toOwnGrid(grid: BeatGrid): OwnGrid {
  return { bpm: grid.bpm, firstBeatSec: grid.firstBeatSec, firstBarSec: grid.firstBarSec ?? null }
}

/**
 * The grid a deck uses: one set in Backspin wins over the one found or imported. When only
 * its tempo is known, the found grid is spaced out to that tempo.
 */
export function withOwnGrid(own: OwnGrid | null, found: BeatGrid | null): BeatGrid | null {
  if (own === null) return found
  if (own.firstBeatSec !== null) {
    return {
      bpm: own.bpm,
      firstBeatSec: own.firstBeatSec,
      ...(own.firstBarSec === null ? {} : { firstBarSec: own.firstBarSec })
    }
  }
  if (found === null || Math.abs(found.bpm - own.bpm) < 0.001) return found
  return respaceGrid(found, own.bpm)
}

/** A typed tempo, or null if it is not one. */
export function parseBpm(text: string): number | null {
  const bpm = Number(text.trim().replace(',', '.'))
  return Number.isFinite(bpm) && bpm >= MIN_BPM && bpm <= MAX_BPM
    ? Math.round(bpm * 100) / 100
    : null
}

/** Taps further apart than this start counting again. */
const TAP_GAP_MS = 2000
/** The tempo is the average over this many taps. */
export const TAPS = 8

/** Works out a tempo from taps in time with the music. */
export class TapTempo {
  private taps: number[] = []

  /** `ms` is when the tap happened. Returns the tempo so far, or null before the second tap. */
  tap(ms: number): number | null {
    const last = this.taps[this.taps.length - 1]
    if (last !== undefined && (ms - last > TAP_GAP_MS || ms <= last)) this.taps = []
    this.taps.push(ms)
    if (this.taps.length > TAPS) this.taps.shift()
    return this.bpm
  }

  get count(): number {
    return this.taps.length
  }

  get bpm(): number | null {
    const n = this.taps.length
    if (n < 2) return null
    const bpm = (60000 * (n - 1)) / (this.taps[n - 1] - this.taps[0])
    return bpm >= MIN_BPM && bpm <= MAX_BPM ? Math.round(bpm * 100) / 100 : null
  }

  reset(): void {
    this.taps = []
  }
}
