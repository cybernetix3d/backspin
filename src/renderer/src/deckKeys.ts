// Which keys the decks sound in, and which decks a track's key mixes with.
import { keyAtRate, keysMatch } from '../../shared/key'
import type { DeckId, DeckState } from '../../shared/types'
import type { Session } from './session'
import type { Reference } from './trackFilter'

/** The key a track sounds in on a deck: moved by its tempo unless key lock is on, and by key shift. */
export function soundingKey(
  key: number,
  s: Pick<DeckState, 'rate' | 'keyLock' | 'keyShift'>
): number {
  return keyAtRate(key, (s.keyLock ? 1 : s.rate) * 2 ** ((s.keyShift ?? 0) / 12))
}

/** The decks to match against, best first: playing ones, or with nothing playing, loaded ones. */
function decksInUse(session: Session): DeckId[] {
  const { state } = session.engine
  const loaded = ([0, 1] as DeckId[]).filter((d) => session.view.decks[d].track !== null)
  const playing = loaded.filter((d) => state[d].playing)
  return playing.length > 0 ? playing : loaded
}

/**
 * The deck the library filters match: the master if it has a track, otherwise a playing deck,
 * otherwise a loaded one. Null with both decks empty.
 */
export function filterReference(session: Session): Reference | null {
  const master = session.perf.master
  const deck =
    master !== null && session.view.decks[master].track !== null ? master : decksInUse(session)[0]
  const track = deck === undefined ? null : session.view.decks[deck].track
  if (deck === undefined || track === null) return null
  const s = session.engine.state[deck]
  return {
    deck,
    key: track.key === null ? null : soundingKey(track.key, s),
    bpm: track.grid === null ? null : Math.round(track.grid.bpm * s.rate * 100) / 100
  }
}

export interface DeckKey {
  deck: DeckId
  key: number
}

/**
 * The keys the decks sound in right now, to match tracks against: the playing decks', or, with
 * nothing playing, the loaded ones'.
 */
export function deckKeys(session: Session): DeckKey[] {
  const { state } = session.engine
  return decksInUse(session).flatMap((deck) => {
    const key = session.view.decks[deck].track?.key ?? null
    return key === null ? [] : [{ deck, key: soundingKey(key, state[deck]) }]
  })
}

/** The decks a key mixes well with. */
export const mixesWith = (key: number | null, decks: DeckKey[]): DeckId[] =>
  key === null ? [] : decks.filter((d) => keysMatch(d.key, key)).map((d) => d.deck)
