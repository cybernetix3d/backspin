// The library's tabs, down its left side as in rekordbox: the music folders, your playlists
// and the ones from rekordbox. Clicking the open tab folds its tree away, so the track list
// gets the whole width; the key at the end folds the whole library away. Folded, the tabs
// lie along the bottom of the window, and any of them brings the library back.
import { useSyncExternalStore } from 'react'
import { TRACKS_MIME } from './drop'
import { SOURCES, type SourceId } from './layout'
import type { Session } from './session'

const ICONS: Record<SourceId, string> = {
  collection: 'M3 3.5v13 M7 3.5v13 M11 4l4.5 12.2',
  playlists: 'M3 5h14 M3 9.5h14 M3 14h6 M14.5 12.5v4.5 M12.2 14.7h4.6',
  rekordbox: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M10 8.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z'
}

export function SourceTabs({ session }: { session: Session }): React.JSX.Element {
  const { layout } = session
  const { mode, folded, source, tree } = useSyncExternalStore(layout.subscribe, layout.getView)
  const open = !folded.includes(mode)
  const queue = useSyncExternalStore(session.queue.subscribe, session.queue.getView)
  const { on: mixing } = useSyncExternalStore(session.autoMix.subscribe, session.autoMix.getView)
  return (
    <nav className="source-tabs" aria-label="Library">
      {SOURCES.map((s) => {
        const current = open && source === s.id
        return (
          <button
            type="button"
            key={s.id}
            aria-current={current}
            aria-expanded={current && tree}
            title={current && tree ? `Hide the ${s.label} list` : `Show ${s.label}`}
            onClick={() => layout.clickSource(s.id)}
            // Tracks dragged over a tab open it, so they can go into a playlist there.
            onDragEnter={(ev) => {
              if (ev.dataTransfer.types.includes(TRACKS_MIME) && !(current && tree))
                layout.openSource(s.id)
            }}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d={ICONS[s.id]} />
            </svg>
            <span>{s.label}</span>
          </button>
        )
      })}
      {!open && (
        <button
          type="button"
          onClick={() => {
            layout.setLibraryShown(true)
            session.queue.show(true)
          }}
        >
          Up next · {queue.paths.length}
          {queue.continuous ? ' · Auto ' + 'AB'[queue.deck] : ''}
          {mixing && ' · Auto mix'}
        </button>
      )}
      {mode === 'browse' ? null : (
        <button
          type="button"
          className="fold"
          aria-label={open ? 'Fold the library away' : 'Bring the library back'}
          title={open ? 'Fold the library away' : 'Bring the library back'}
          onClick={() => layout.setLibraryShown(!open)}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d={open ? 'M5 8l5 5 5-5' : 'M5 12l5-5 5 5'} />
          </svg>
        </button>
      )}
    </nav>
  )
}
