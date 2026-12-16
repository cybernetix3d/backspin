import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { LibraryTrack, SortKey } from '../../shared/library'
import type { DeckId } from '../../shared/types'
import { TRACK_MIME } from './drop'
import { addedText, lengthText } from './libraryText'
import type { Session } from './session'
import { cssVar, fitCanvas } from './useFrame'

/** Every row is this tall, so only the rows in view need to be drawn. */
const ROW_H = 34
const SPARE_ROWS = 6

const COLUMNS: { key: SortKey | null; label: string; num?: boolean }[] = [
  { key: 'title', label: 'Title' },
  { key: 'artist', label: 'Artist' },
  { key: null, label: 'Preview' },
  { key: 'bpm', label: 'BPM', num: true },
  { key: 'durationSec', label: 'Length', num: true },
  { key: 'addedAt', label: 'Added', num: true }
]

export function LibraryPanel({ session }: { session: Session }): React.JSX.Element {
  const { library } = session
  const view = useSyncExternalStore(library.subscribe, library.getView)
  const [dropping, setDropping] = useState(false)

  const onDrop = (ev: React.DragEvent): void => {
    ev.preventDefault()
    setDropping(false)
    void window.api.library.add([...ev.dataTransfer.files].map((f) => window.api.pathForFile(f)))
  }

  return (
    <section
      className={`library${dropping ? ' dropping' : ''}`}
      aria-label="Library"
      onDragOver={(ev) => {
        if (!ev.dataTransfer.types.includes('Files')) return
        ev.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(ev) => {
        if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setDropping(false)
      }}
      onDrop={onDrop}
    >
      <nav className="folders" aria-label="Music folders">
        <button type="button" aria-current={view.folder === null} onClick={() => library.openFolder(null)}>
          <b>All tracks</b> <span>{view.total.toLocaleString()}</span>
        </button>
        {view.folders.map((f) => (
          <div className="folder" key={f.path}>
            <button
              type="button"
              aria-current={view.folder === f.path}
              title={f.path}
              style={{ paddingLeft: 10 + f.depth * 14 }}
              onClick={() => library.openFolder(f.path)}
            >
              <b>{f.name}</b>
              {f.found ? <span>{f.count.toLocaleString()}</span> : <span className="lost">Not found</span>}
            </button>
            {f.root ? (
              <button
                type="button"
                className="forget"
                aria-label={`Remove ${f.name} from the library`}
                title="Remove from the library. Your music files stay where they are."
                onClick={() => void window.api.library.remove(f.path)}
              >
                ×
              </button>
            ) : null}
          </div>
        ))}
        <button type="button" className="add" onClick={() => void window.api.library.pickFolder()}>
          Add a music folder
        </button>
        {view.folders.length > 0 ? (
          <button type="button" className="add" disabled={view.scanning} onClick={() => void window.api.library.scan()}>
            Check for new music
          </button>
        ) : null}
      </nav>
      <TrackList session={session} />
    </section>
  )
}

function TrackList({ session }: { session: Session }): React.JSX.Element {
  const { library } = session
  const view = useSyncExternalStore(library.subscribe, library.getView)
  const { decks } = useSyncExternalStore(session.subscribe, session.getView)
  const searchRef = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [win, setWin] = useState({ top: 0, height: 600 })
  const { rows, chosen } = view

  useEffect(() => {
    const el = scroller.current
    if (el === null) return
    const measure = (): void => setWin({ top: el.scrollTop, height: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Keep the chosen track in view when it is moved by knob or key.
  const { moves } = library
  useEffect(() => {
    const el = scroller.current
    const at = library.view.rows.findIndex((t) => t.path === library.view.chosen)
    if (el === null || at < 0) return
    if (at * ROW_H < el.scrollTop) el.scrollTop = at * ROW_H
    else if ((at + 1) * ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = (at + 1) * ROW_H - el.clientHeight
  }, [moves, library])

  // A different folder or search starts from the top.
  useEffect(() => {
    if (scroller.current !== null) scroller.current.scrollTop = 0
  }, [view.folder, view.query, view.sort])

  useEffect(() => {
    const onKey = (ev: KeyboardEvent): void => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'f') {
        ev.preventDefault()
        searchRef.current?.select()
        return
      }
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return
      const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 0) / ROW_H) - 1)
      const step = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page }[ev.key]
      if (step !== undefined) {
        ev.preventDefault()
        library.move(step)
      } else if (ev.key === 'Enter' && !ev.repeat && !(ev.target instanceof HTMLButtonElement)) {
        if (library.view.chosen !== null) session.loadToFreeDeck(library.view.chosen)
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [library, session])

  const first = Math.max(0, Math.floor(win.top / ROW_H) - SPARE_ROWS)
  const last = Math.min(rows.length, Math.ceil((win.top + win.height) / ROW_H) + SPARE_ROWS)

  return (
    <div className="list">
      <div className="search">
        <input
          ref={searchRef}
          type="search"
          placeholder="Search title, artist or BPM"
          aria-label="Search tracks"
          value={view.query}
          onChange={(ev) => library.search(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key !== 'Escape') return
            library.search('')
            ev.currentTarget.blur()
          }}
        />
        <span className="count">{rows.length === 1 ? '1 track' : `${rows.length.toLocaleString()} tracks`}</span>
      </div>

      <div className="table" role="table" aria-label="Tracks" aria-rowcount={rows.length}>
        <div className="row head" role="row">
          {COLUMNS.map(({ key, label, num }) => (
            <span
              key={label}
              role="columnheader"
              className={num ? 'num' : ''}
              aria-sort={key !== view.sort.key ? undefined : view.sort.down ? 'descending' : 'ascending'}
            >
              {key === null ? (
                label
              ) : (
                <button type="button" onClick={() => library.sortBy(key)}>
                  {label}
                  {key === view.sort.key ? <i aria-hidden="true">{view.sort.down ? ' ↓' : ' ↑'}</i> : null}
                </button>
              )}
            </span>
          ))}
        </div>
        <div
          className="rows"
          ref={scroller}
          onScroll={(ev) => setWin({ top: ev.currentTarget.scrollTop, height: ev.currentTarget.clientHeight })}
        >
          {rows.length === 0 ? (
            <div className="empty">
              {view.folders.length === 0
                ? 'Add a music folder, or drop one here, and its tracks show up in this list.'
                : view.query !== ''
                  ? 'Nothing matches that search.'
                  : view.scanning
                    ? 'Looking for music.'
                    : 'No MP3, FLAC, WAV or M4A files here.'}
              {view.folders.length === 0 ? (
                <button type="button" onClick={() => void window.api.library.pickFolder()}>
                  Add a music folder
                </button>
              ) : null}
            </div>
          ) : (
            <div style={{ height: rows.length * ROW_H, paddingTop: first * ROW_H }}>
              {rows.slice(first, last).map((t, i) => (
                <TrackRow
                  key={t.path}
                  track={t}
                  session={session}
                  index={first + i}
                  chosen={t.path === chosen}
                  onDecks={([0, 1] as DeckId[]).filter((d) => decks[d].track?.path === t.path)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function TrackRow(props: {
  track: LibraryTrack
  session: Session
  index: number
  chosen: boolean
  onDecks: DeckId[]
}): React.JSX.Element {
  const { track, session, index, chosen, onDecks } = props
  return (
    <div
      className={`row${chosen ? ' chosen' : ''}`}
      role="row"
      aria-rowindex={index + 1}
      aria-selected={chosen}
      draggable
      onDragStart={(ev) => {
        ev.dataTransfer.setData(TRACK_MIME, track.path)
        ev.dataTransfer.effectAllowed = 'copy'
      }}
      onClick={() => session.library.choose(track.path)}
      onDoubleClick={() => session.loadToFreeDeck(track.path)}
    >
      <span role="cell" className="title" title={track.path}>
        {onDecks.map((d) => (
          <b key={d} className={`on-deck ${d === 0 ? 'a' : 'b'}`} title={`On deck ${d === 0 ? 'A' : 'B'}`}>
            {d === 0 ? 'A' : 'B'}
          </b>
        ))}
        <span>{track.title}</span>
        <span className="load-to" onDoubleClick={(ev) => ev.stopPropagation()}>
          {([0, 1] as DeckId[]).map((d) => (
            <button
              type="button"
              key={d}
              className={d === 0 ? 'a' : 'b'}
              aria-label={`Load ${track.title} to deck ${d === 0 ? 'A' : 'B'}`}
              onClick={() => void session.loadPath(d, track.path)}
            >
              {d === 0 ? 'Load A' : 'Load B'}
            </button>
          ))}
        </span>
      </span>
      <span role="cell" className="dim">
        {track.artist}
      </span>
      <span role="cell">
        <Preview points={track.preview} />
      </span>
      <Bpm track={track} />
      <span role="cell" className="num dim">
        {lengthText(track.durationSec)}
      </span>
      <span role="cell" className="num dim">
        {addedText(track.addedAt)}
      </span>
    </div>
  )
}

function Bpm({ track }: { track: LibraryTrack }): React.JSX.Element {
  const text = {
    new: 'Waiting',
    unreadable: 'Cannot read',
    'too-long': 'Over 30 min',
    ready: track.bpm === null ? 'No beat' : track.bpm.toFixed(2)
  }[track.status]
  return (
    <span role="cell" className={`num${track.bpm !== null ? ' bpm' : track.status === 'new' || track.status === 'ready' ? ' dim' : ' problem'}`}>
      {text}
    </span>
  )
}

function Preview({ points }: { points: Uint8Array | null }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (canvas === null) return
    const draw = (): void => {
      fitCanvas(canvas)
      const g = canvas.getContext('2d')
      if (g === null) return
      const { width, height } = canvas
      g.clearRect(0, 0, width, height)
      if (points === null) return
      g.fillStyle = cssVar('--text-faint')
      const step = width / points.length
      points.forEach((p, i) => {
        const h = Math.max(1, (p / 255) * height)
        g.fillRect(i * step, (height - h) / 2, Math.max(1, step * 0.7), h)
      })
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [points])
  return <canvas ref={ref} className="mini" aria-hidden="true" />
}
