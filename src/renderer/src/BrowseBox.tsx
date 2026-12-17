// The box that follows the browse knob: the chosen track, the ones either side of it, and
// where it is in the list. It fades a moment after the knob stops.
import { useSyncExternalStore } from 'react'
import { wheelName } from '../../shared/key'
import type { LibraryTrack } from '../../shared/library'
import { Cover } from './Cover'
import { deckKeys, mixesWith } from './deckKeys'
import { KeyChip } from './KeyChip'
import { lengthText } from './libraryText'
import type { Session } from './session'

function Near({ track }: { track: LibraryTrack | undefined }): React.JSX.Element {
  return (
    <div className="near">
      <span>
        {track === undefined ? '' : [track.title, track.artist].filter(Boolean).join(' · ')}
      </span>
      <span>
        {track === undefined
          ? ''
          : [track.bpm?.toFixed(2), track.key === null ? null : wheelName(track.key)]
              .filter(Boolean)
              .join(' · ')}
      </span>
    </div>
  )
}

export function BrowseBox({ session }: { session: Session }): React.JSX.Element | null {
  const shown = useSyncExternalStore(session.browse.subscribe, session.browse.getShown)
  const { rows, chosen } = useSyncExternalStore(session.library.subscribe, session.library.getView)
  const at = rows.findIndex((t) => t.path === chosen)
  const track = rows[at]
  if (track === undefined) return null
  const length = lengthText(track.durationSec)
  return (
    <div className="browse" data-shown={shown} aria-hidden={!shown} role="status">
      <Near track={rows[at - 1]} />
      <div className="now">
        <Cover session={session} track={track} />
        <div>
          <h4>{track.title}</h4>
          <p>{[track.artist, length].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="facts">
          {track.bpm === null ? null : (
            <span className="bpm">
              {track.bpm.toFixed(2)}
              <small>BPM</small>
            </span>
          )}
          <KeyChip keyNum={track.key} decks={mixesWith(track.key, deckKeys(session))} />
        </div>
      </div>
      <Near track={rows[at + 1]} />
      <div className="foot">
        <span>Press LOAD on a deck to put it there</span>
        <b>
          {(at + 1).toLocaleString()} / {rows.length.toLocaleString()}
        </b>
      </div>
    </div>
  )
}
