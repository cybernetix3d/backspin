// A track's key in its key-wheel colour, filled when it mixes with a deck.
import { keyName, wheelHour, wheelName } from '../../shared/key'
import type { DeckId } from '../../shared/types'
import { keyTint } from './palette'

const LETTER = ['A', 'B']

export function KeyChip({
  keyNum,
  decks
}: {
  keyNum: number | null
  /** The decks it mixes with. */
  decks: DeckId[]
}): React.JSX.Element | null {
  if (keyNum === null) return null
  const match = decks.length > 0
  return (
    <span
      className={`camelot${match ? ' match' : ''}`}
      style={keyTint(wheelHour(keyNum))}
      title={
        match ? `Mixes well with deck ${decks.map((d) => LETTER[d]).join(' and ')}` : undefined
      }
    >
      {decks.map((d) => (
        <em key={d}>{LETTER[d]}</em>
      ))}
      {wheelName(keyNum)} <i>{keyName(keyNum)}</i>
    </span>
  )
}
