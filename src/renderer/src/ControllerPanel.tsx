import type { DeckId } from '../../shared/types'
import { DeckSurface } from './DeckSurface'
import { useDeckDrop } from './drop'
import { Mixer } from './Mixer'
import type { Session } from './session'

function Side({ session, deck }: { session: Session; deck: DeckId }): React.JSX.Element {
  const { dropping, dropProps } = useDeckDrop(session, deck)
  const letter = deck === 0 ? 'a' : 'b'
  return (
    <section
      className={`deck ${letter}${dropping ? ' dropping' : ''}`}
      aria-label={`Deck ${letter.toUpperCase()} controls`}
      {...dropProps}
    >
      <DeckSurface session={session} deck={deck} />
    </section>
  )
}

/** The FLX4, drawn. */
export function ControllerPanel({ session }: { session: Session }): React.JSX.Element {
  return (
    <div className="controller">
      <Side session={session} deck={0} />
      <Mixer session={session} />
      <Side session={session} deck={1} />
    </div>
  )
}
