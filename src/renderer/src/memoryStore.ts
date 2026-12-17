// Memory cues and saved loops, kept per track. Set in Backspin they win over rekordbox's,
// as hot cues do; until then a track starts with the memory cues rekordbox had.
import type { MemoryCue } from '../../shared/types'

const MEMORY_KEY = 'memory-cues:'

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** The memory cues saved for this file, or null if none were ever set here. */
export function savedMemoryCues(store: Store, path: string): MemoryCue[] | null {
  const text = store.getItem(MEMORY_KEY + path)
  if (text === null) return null
  try {
    const saved: unknown = JSON.parse(text)
    if (!Array.isArray(saved)) return null
    return saved.flatMap((c: unknown): MemoryCue[] => {
      if (typeof c !== 'object' || c === null) return []
      const { sec, endSec, name } = c as Partial<MemoryCue>
      if (typeof sec !== 'number' || !(sec >= 0)) return []
      const end = typeof endSec === 'number' && endSec > sec ? endSec : null
      return [{ sec, endSec: end, name: typeof name === 'string' ? name : '' }]
    })
  } catch {
    return null
  }
}

export function saveMemoryCues(store: Store, path: string, cues: readonly MemoryCue[]): void {
  store.setItem(MEMORY_KEY + path, JSON.stringify(cues))
}

/** rekordbox's memory cues, which are times only. */
export const memoryFromRekordbox = (times: readonly number[] | undefined): MemoryCue[] =>
  (times ?? []).map((sec) => ({ sec, endSec: null, name: '' }))
