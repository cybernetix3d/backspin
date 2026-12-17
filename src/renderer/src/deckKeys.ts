// Which keys the decks sound in, and which decks a track's key mixes with.
import { keyAtRate, keysMatch } from '../../shared/key'
import type { DeckId } from '../../shared/types'
import type { Session } from './session'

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
  const loaded = ([0, 1] as DeckId[]).filter((d) => session.view.decks[d].track !== null)
  const playing = loaded.filter((d) => state[d].playing)
  return (playing.length > 0 ? playing : loaded).flatMap((deck) => {
    const key = session.view.decks[deck].track?.key ?? null
    return key === null ? [] : [{ deck, key: keyAtRate(key, state[deck].rate) }]
  })
}

/** The decks a key mixes well with. */
export const mixesWith = (key: number | null, decks: DeckKey[]): DeckId[] =>
  key === null ? [] : decks.filter((d) => keysMatch(d.key, key)).map((d) => d.deck)
