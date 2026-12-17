// Each track's loudness, measured once and kept, so loading it again is instant.
import { loudnessDb } from '../../audio/loudness'

const PREFIX = 'loudness:'
/** Bumped if the measure changes, so old readings are measured again. */
const VERSION = 1

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** The track's loudness in dB (null for silence), from the store or measured now and kept. */
export function trackLoudness(
  store: Store,
  path: string,
  channels: readonly Float32Array[],
  sampleRate: number
): number | null {
  try {
    const saved = JSON.parse(store.getItem(PREFIX + path) ?? 'null') as unknown
    if (
      typeof saved === 'object' &&
      saved !== null &&
      (saved as { v?: unknown }).v === VERSION &&
      'db' in saved
    ) {
      const { db } = saved as { db: unknown }
      if (db === null || (typeof db === 'number' && Number.isFinite(db))) return db
    }
  } catch {
    // measure it again
  }
  const db = loudnessDb(channels, sampleRate)
  try {
    store.setItem(PREFIX + path, JSON.stringify({ v: VERSION, db }))
  } catch {
    // storage full: measured each time instead
  }
  return db
}
