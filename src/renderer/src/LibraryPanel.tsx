import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { keyAtRate, keyName, keysMatch, wheelName } from '../../shared/key'
import { PREVIEW_POINTS, type LibraryTrack, type SortKey } from '../../shared/library'
import type { DeckId } from '../../shared/types'
import { drawBands } from './bandsDraw'
import { Cover } from './Cover'
import { TRACK_MIME } from './drop'
import { addedText, lengthText } from './libraryText'
import type { Session } from './session'
import { fitCanvas, useFrame } from './useFrame'

/** Every row is this tall, so only the rows in view need to be drawn. */
const ROW_H = 36
const SPARE_ROWS = 6
const LETTER = ['A', 'B']

/** `extra` columns make way when the list is narrow. */
const COLUMNS: { key: SortKey | null; label: string; kind?: 'num' | 'extra' | 'num extra' }[] = [
  { key: null, label: '' },
  { key: null, label: 'Preview' },
  { key: 'title', label: 'Title' },
  { key: 'artist', label: 'Artist' },
  { key: 'bpm', label: 'BPM', kind: 'num' },
  { key: 'key', label: 'Key' },
  { key: 'durationSec', label: 'Length', kind: 'num' },
  { key: 'genre', label: 'Genre' },
  { key: 'album', label: 'Album', kind: 'extra' },
  { key: 'year', label: 'Year', kind: 'num extra' },
  { key: 'format', label: 'Type', kind: 'extra' },
  { key: 'addedAt', label: 'Added', kind: 'num' }
]

export function LibraryPanel({ session }: { session: Session }): React.JSX.Element {
  const { library } = session
  const view = useSyncExternalStore(library.subscribe, library.getView)
  const [dropping, setDropping] = useState(false)

  const onDrop = (ev: React.DragEvent): void => {
    ev.preventDefault()
    setDropping(false)
    const paths = [...ev.dataTransfer.files].map((f) => window.api.pathForFile(f))
    // A rekordbox export dropped here is imported; folders are added.
    const xml = paths.find((p) => p.toLowerCase().endsWith('.xml'))
    if (xml !== undefined) void library.importRekordbox(xml)
    void window.api.library.add(paths.filter((p) => p !== xml))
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
        <button
          type="button"
          aria-current={view.folder === null && view.playlist === null}
          onClick={() => library.openFolder(null)}
        >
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
              {f.found ? (
                <span>{f.count.toLocaleString()}</span>
              ) : (
                <span className="lost">Not found</span>
              )}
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
          <button
            type="button"
            className="add"
            disabled={view.scanning}
            onClick={() => void window.api.library.scan()}
          >
            Check for new music
          </button>
        ) : null}

        <h3>Playlists</h3>
        {view.playlists.map((p) => (
          <button
            type="button"
            key={p.id}
            className={p.folder ? 'list-folder' : undefined}
            aria-current={view.playlist === p.id}
            aria-expanded={p.folder ? p.open : undefined}
            title={p.name}
            style={{ paddingLeft: 10 + p.depth * 14 }}
            onClick={() => library.openPlaylist(p.id)}
          >
            <b>
              {p.folder ? <i aria-hidden="true">{p.open ? '▾ ' : '▸ '}</i> : null}
              {p.name}
            </b>
            {p.folder ? null : <span>{p.count.toLocaleString()}</span>}
          </button>
        ))}
        <button
          type="button"
          className="add"
          disabled={view.importing}
          title="In rekordbox: File > Export Collection in xml format. Then choose that file here, or drop it on the library."
          onClick={() => void library.importRekordbox()}
        >
          {view.importing ? 'Importing…' : 'Import from rekordbox'}
        </button>
        {view.importNote === null ? null : (
          <p className="note" role="status">
            {view.importNote}
          </p>
        )}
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
  // Keys on the decks right now, to mark the tracks that mix well with them.
  const [deckKeys, setDeckKeys] = useState('')
  useFrame(() => {
    const { state } = session.engine
    const loaded = ([0, 1] as DeckId[]).filter((d) => session.view.decks[d].track !== null)
    const playing = loaded.filter((d) => state[d].playing)
    const keys = (playing.length > 0 ? playing : loaded).flatMap((d) => {
      const key = session.view.decks[d].track?.key ?? null
      return key === null ? [] : [keyAtRate(key, state[d].rate)]
    })
    setDeckKeys(keys.join())
  })
  const wanted = deckKeys === '' ? [] : deckKeys.split(',').map(Number)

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
    else if ((at + 1) * ROW_H > el.scrollTop + el.clientHeight)
      el.scrollTop = (at + 1) * ROW_H - el.clientHeight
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
          placeholder="Search title, artist, genre, key or BPM"
          aria-label="Search tracks"
          value={view.query}
          onChange={(ev) => library.search(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key !== 'Escape') return
            library.search('')
            ev.currentTarget.blur()
          }}
        />
        <span className="count">
          {rows.length === 1 ? '1 track' : `${rows.length.toLocaleString()} tracks`}
        </span>
      </div>

      <div
        className={`table${view.numbers === null ? '' : ' numbered'}`}
        role="table"
        aria-label="Tracks"
        aria-rowcount={rows.length}
      >
        <div className="row head" role="row">
          {view.numbers === null ? null : (
            <span
              role="columnheader"
              className="num"
              aria-sort={view.inOrder ? 'ascending' : undefined}
            >
              <button type="button" title="Playlist order" onClick={() => library.playlistOrder()}>
                #{view.inOrder ? <i aria-hidden="true"> ↑</i> : null}
              </button>
            </span>
          )}
          {COLUMNS.map(({ key, label, kind }) => (
            <span
              key={label}
              role="columnheader"
              className={kind}
              aria-sort={
                key !== view.sort.key || (view.numbers !== null && view.inOrder)
                  ? undefined
                  : view.sort.down
                    ? 'descending'
                    : 'ascending'
              }
            >
              {key === null ? (
                label
              ) : (
                <button type="button" onClick={() => library.sortBy(key)}>
                  {label}
                  {key === view.sort.key && !(view.numbers !== null && view.inOrder) ? (
                    <i aria-hidden="true">{view.sort.down ? ' ↓' : ' ↑'}</i>
                  ) : null}
                </button>
              )}
            </span>
          ))}
        </div>
        <div
          className="rows"
          ref={scroller}
          onScroll={(ev) =>
            setWin({ top: ev.currentTarget.scrollTop, height: ev.currentTarget.clientHeight })
          }
        >
          {rows.length === 0 ? (
            <div className="empty">
              {view.playlist !== null && view.query === ''
                ? 'This playlist is empty.'
                : view.folders.length === 0 && view.playlist === null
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
                  number={view.numbers?.get(t.path) ?? null}
                  chosen={t.path === chosen}
                  mixes={t.key !== null && wanted.some((k) => keysMatch(k, t.key as number))}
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
  /** Its place in the open playlist, or null outside playlists. */
  number: number | null
  chosen: boolean
  /** Its key goes with what is on the decks. */
  mixes: boolean
  onDecks: DeckId[]
}): React.JSX.Element {
  const { track, session, index, number, chosen, mixes, onDecks } = props
  const missing = track.status === 'missing'
  return (
    <div
      className={`row${chosen ? ' chosen' : ''}${missing ? ' missing' : ''}`}
      role="row"
      aria-rowindex={index + 1}
      aria-selected={chosen}
      draggable
      onDragStart={(ev) => {
        ev.dataTransfer.setData(TRACK_MIME, track.path)
        ev.dataTransfer.effectAllowed = 'copy'
      }}
      onClick={() => session.library.choose(track.path)}
      onDoubleClick={() => !missing && session.loadToFreeDeck(track.path)}
    >
      {number === null ? null : (
        <span role="cell" className="num dim">
          {number}
        </span>
      )}
      <span role="cell" className="art">
        <Cover session={session} track={track} />
      </span>
      <span role="cell">
        <Preview points={track.preview} />
      </span>
      <span
        role="cell"
        className="title"
        title={missing ? `Not on this computer: ${track.path}` : track.path}
      >
        {onDecks.map((d) => (
          <b key={d} className="on-deck" title={`On deck ${LETTER[d]}`}>
            {LETTER[d]}
          </b>
        ))}
        <span>{track.title}</span>
        {missing ? <em className="gone">Not found</em> : null}
        <span className="load-to" onDoubleClick={(ev) => ev.stopPropagation()}>
          {([0, 1] as DeckId[]).map((d) => (
            <button
              type="button"
              key={d}
              title={`Load to deck ${LETTER[d]}`}
              aria-label={`Load ${track.title} to deck ${LETTER[d]}`}
              onClick={() => void session.loadPath(d, track.path)}
            >
              {LETTER[d]}
            </button>
          ))}
        </span>
      </span>
      <span role="cell" className="dim">
        {track.artist}
      </span>
      <Bpm track={track} />
      <span
        role="cell"
        className={`key${mixes ? ' mixes' : ''}`}
        title={mixes ? 'Mixes well with what is on the decks' : undefined}
      >
        {track.key === null ? null : (
          <>
            <b>{wheelName(track.key)}</b> {keyName(track.key)}
          </>
        )}
      </span>
      <span role="cell" className="num dim">
        {lengthText(track.durationSec)}
      </span>
      <span role="cell" className="dim">
        {track.genre}
      </span>
      <span role="cell" className="dim extra">
        {track.album}
      </span>
      <span role="cell" className="num dim extra">
        {track.year}
      </span>
      <span role="cell" className="dim extra">
        {track.format}
      </span>
      <span role="cell" className="num dim">
        {missing ? null : addedText(track.addedAt)}
      </span>
    </div>
  )
}

function Bpm({ track }: { track: LibraryTrack }): React.JSX.Element {
  const text = {
    new: 'Waiting',
    unreadable: 'Cannot read',
    'too-long': 'Over 30 min',
    ready: track.bpm === null ? 'No beat' : track.bpm.toFixed(2),
    missing: track.bpm === null ? '' : track.bpm.toFixed(2)
  }[track.status]
  return (
    <span
      role="cell"
      className={`num${track.bpm !== null ? ' bpm' : track.status === 'new' || track.status === 'ready' ? ' dim' : ' problem'}`}
    >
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
      g.clearRect(0, 0, canvas.width, canvas.height)
      if (points === null) return
      const band = (n: number): Float32Array =>
        Float32Array.from(
          points.subarray(n * PREVIEW_POINTS, (n + 1) * PREVIEW_POINTS),
          (v) => v / 255
        )
      drawBands(
        g,
        { low: band(0), mid: band(1), high: band(2) },
        0,
        PREVIEW_POINTS - 1,
        (i) => (i / PREVIEW_POINTS) * canvas.width
      )
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [points])
  return <canvas ref={ref} className="mini" aria-hidden="true" />
}
