// Narrowing the library down to what mixes: tracks whose key goes with the deck, near its
// tempo or in a typed tempo range, with enough stars, or with a colour tag.
import { keysMatch } from '../../shared/key'
import { tagNames, type LibraryTrack } from '../../shared/library'
import type { DeckId } from '../../shared/types'

export interface TrackFilter {
  /** Only keys that mix with the reference deck's: the same, one step round the wheel, or relative. */
  keyMatch: boolean
  /** Only tempos within this many percent of the reference deck's, or null. */
  nearPct: number | null
  /** A typed tempo range; either end may be left open. Not used while `nearPct` is set. */
  bpmMin: number | null
  bpmMax: number | null
  /** At least this many stars; 0 for any. */
  minRating: number
  /** Any of these colour tags; empty for any. */
  colours: readonly number[]
  /** Match any selected genre and any selected group. '' means untagged. */
  genres: readonly string[]
  groups: readonly string[]
}

/** The deck the filters match against: the master, or the playing or loaded one. */
export interface Reference {
  deck: DeckId
  /** The key it sounds in now, with its tempo, key lock and key shift. */
  key: number | null
  /** The tempo it plays at now. */
  bpm: number | null
}

export const NO_FILTER: TrackFilter = {
  keyMatch: false,
  nearPct: null,
  bpmMin: null,
  bpmMax: null,
  minRating: 0,
  colours: [],
  genres: [],
  groups: []
}

/** The "near the deck" steps offered, in percent. */
export const NEAR_STEPS = [3, 6, 10] as const

/** How many filters are on, for the Filter key's count. */
export function filtersOn(f: TrackFilter): number {
  return (
    (f.keyMatch ? 1 : 0) +
    (f.nearPct !== null || f.bpmMin !== null || f.bpmMax !== null ? 1 : 0) +
    (f.minRating > 0 ? 1 : 0) +
    (f.colours.length > 0 ? 1 : 0) +
    (f.genres.length > 0 ? 1 : 0) +
    (f.groups.length > 0 ? 1 : 0)
  )
}

/** The tempo range a filter asks for now, or null for any. */
export function bpmRange(
  f: TrackFilter,
  ref: Reference | null
): { min: number; max: number } | null {
  if (f.nearPct !== null) {
    if (ref?.bpm == null) return null
    return { min: ref.bpm * (1 - f.nearPct / 100), max: ref.bpm * (1 + f.nearPct / 100) }
  }
  if (f.bpmMin === null && f.bpmMax === null) return null
  const min = f.bpmMin ?? 0
  const max = f.bpmMax ?? Infinity
  return min <= max ? { min, max } : { min: max, max: min }
}

/**
 * A test for each track. A filter that needs the deck lets everything through while no deck
 * has what it needs, rather than show an empty list.
 */
export function trackPasses(f: TrackFilter, ref: Reference | null): (t: LibraryTrack) => boolean {
  const range = bpmRange(f, ref)
  const key = f.keyMatch ? (ref?.key ?? null) : null
  const colours = new Set(f.colours)
  const genres = new Set(f.genres.map((v) => v.toLowerCase()))
  const groups = new Set(f.groups.map((v) => v.toLowerCase()))
  const matches = (wanted: Set<string>, values: string[]): boolean =>
    values.length === 0 ? wanted.has('') : values.some((v) => wanted.has(v.toLowerCase()))
  return (t) =>
    (key === null || (t.key !== null && keysMatch(key, t.key))) &&
    (range === null ||
      (t.bpm !== null && t.bpm >= range.min - 1e-9 && t.bpm <= range.max + 1e-9)) &&
    t.rating >= f.minRating &&
    (colours.size === 0 || (t.colour !== null && colours.has(t.colour))) &&
    (genres.size === 0 || matches(genres, tagNames([t.genre]))) &&
    (groups.size === 0 || matches(groups, t.groups))
}
