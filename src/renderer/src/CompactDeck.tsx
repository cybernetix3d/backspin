// A deck for playing on the controller: its track, time and whole waveform, then the pads, the
// loop keys and the sync keys in one low row. Deck B is the mirror of deck A, so the pads
// are on the outside of both. The beat grid keys sit beside each scrolling waveform.
import type { DeckId } from '../../shared/types'
import { DeckStrip } from './DeckStrip'
import { DeckPads, DeckTransport } from './DeckSurface'
import type { DeckView, Session } from './session'

export function CompactDeck({
  session,
  deck,
  view
}: {
  session: Session
  deck: DeckId
  view: DeckView
}): React.JSX.Element {
  return (
    <DeckStrip session={session} deck={deck} view={view} size="compact">
      <DeckPads session={session} deck={deck} grip={false} />
      <DeckTransport session={session} deck={deck} />
    </DeckStrip>
  )
}
