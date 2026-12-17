// Keeps each track's drop marks, and the found drops the DJ threw out, between sessions.
import type { SavedDrops } from '../../controller/build'

const DROPS_KEY = 'drops:'

const times = (value: unknown): number[] | null =>
  Array.isArray(value)
    ? value.filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t >= 0)
    : null

/** The drop marks saved for a file. Nothing saved, or a save that can't be read, gives none. */
export function savedDrops(store: Pick<Storage, 'getItem'>, path: string): SavedDrops {
  const text = store.getItem(DROPS_KEY + path)
  if (text === null) return { marks: [], rejected: [] }
  try {
    const saved = JSON.parse(text) as { marks?: unknown; rejected?: unknown } | null
    const marks = times(saved?.marks)
    const rejected = times(saved?.rejected)
    return marks !== null && rejected !== null ? { marks, rejected } : { marks: [], rejected: [] }
  } catch {
    return { marks: [], rejected: [] }
  }
}

/** Saves a file's drop marks. With none left to keep, the entry is removed. */
export function saveDrops(
  store: Pick<Storage, 'setItem' | 'removeItem'>,
  path: string,
  saved: SavedDrops
): void {
  if (saved.marks.length === 0 && saved.rejected.length === 0) store.removeItem(DROPS_KEY + path)
  else store.setItem(DROPS_KEY + path, JSON.stringify(saved))
}
