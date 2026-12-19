import type { DeckId } from '../../shared/types'
import type { DeckTrack, Session } from './session'

/** Beats to move the grid by, what the key says, and what it does. */
const GRID_MOVES: [number, string, string][] = [
  [-1, '1', 'Grid one beat earlier: the bar starts a beat sooner'],
  [-0.5, '½', 'Grid half a beat earlier'],
  [0.5, '½', 'Grid half a beat later'],
  [1, '1', 'Grid one beat later: the bar starts a beat later']
]

const Earlier = (): React.JSX.Element => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="M8 2 4 6l4 4" />
  </svg>
)
const Later = (): React.JSX.Element => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="m4 2 4 4-4 4" />
  </svg>
)

export function BeatGridKeys({
  session,
  deck,
  track
}: {
  session: Session
  deck: DeckId
  track: DeckTrack | null
}): React.JSX.Element {
  const { perf } = session
  return (
    <span
      className={`grid-shift c-grid${track?.gridShifted === true ? ' moved' : ''}`}
      role="group"
      aria-label={'Move the beat grid on deck ' + 'AB'[deck]}
      title={
        track?.gridShifted === true
          ? 'Beat grid moved by hand for this track'
          : 'Move the beat grid and its red bar markers. Kept for this track.'
      }
    >
      <span className="housing-label">Beat grid</span>
      <span className="housing">
        {GRID_MOVES.map(([beats, text, label]) => (
          <button
            type="button"
            key={beats}
            className={`hw${track?.gridShifted === true ? ' on' : ''}`}
            aria-label={label}
            title={label}
            disabled={track?.grid == null}
            onClick={() => perf.shiftGrid(deck, beats)}
          >
            {beats < 0 ? <Earlier /> : null}
            {text}
            {beats > 0 ? <Later /> : null}
          </button>
        ))}
      </span>
    </span>
  )
}
