import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ContextMenu } from './ContextMenu'
import type { MenuEntry, Point } from './menuPlace'
import { LibraryDialog, type DialogSpec } from './LibraryDialog'
import type { PlaylistRow } from './library'
import { newPlaylist, playlistMenu, trackMenu } from './libraryMenus'
import { deckKeys, filterReference, mixesWith, type DeckKey } from './deckKeys'
import { SOURCES } from './layout'
import { LibraryFilters } from './LibraryFilters'
import { filtersOn } from './trackFilter'
import { KeyChip } from './KeyChip'
import {
  COLUMN_STORAGE,
  COLUMNS,
  columnLayout,
  readColumns,
  type ColumnKey,
  type ColumnChoices
} from './libraryColumns'
import { SourceTabs } from './SourceTabs'
import { TipCard } from './TipCard'
import { PREVIEW_POINTS, TRACK_COLOURS, type LibraryTrack } from '../../shared/library'
import type { DeckId } from '../../shared/types'
import { drawBands } from './bandsDraw'
import { Cover } from './Cover'
import { TRACK_MIME, TRACKS_MIME } from './drop'
import { addedText, lengthText } from './libraryText'
import type { Session } from './session'
import { fitCanvas, useFrame } from './useFrame'
import { QueueButton, UpNext } from './UpNext'
import { hotCueVar } from './palette'

/** Every row is this tall, so only the rows in view need to be drawn. */
const ROW_H = 28
const SPARE_ROWS = 6
const LETTER = ['A', 'B']

/** Opens the right-click menu for a track at a point on the screen. */
type OpenMenu = (path: string, at: Point) => void

export function LibraryPanel({ session }: { session: Session }): React.JSX.Element {
  const { library } = session
  const view = useSyncExternalStore(library.subscribe, library.getView)
  const { layout } = session
  const { mode, folded, source, tree } = useSyncExternalStore(layout.subscribe, layout.getView)
  const open = !folded.includes(mode)
  const queue = useSyncExternalStore(session.queue.subscribe, session.queue.getView)
  const [dropping, setDropping] = useState(false)
  /** The playlist tracks are being dragged over. */
  const [dropList, setDropList] = useState<number | null>(null)
  const [menu, setMenu] = useState<{ at: Point; entries: MenuEntry[]; label: string } | null>(null)
  const [dialog, setDialog] = useState<{
    spec: DialogSpec
    done: (answer: string | null) => void
  } | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const ask = useCallback(
    (spec: DialogSpec) =>
      new Promise<string | null>((resolve) =>
        setDialog({
          spec,
          done: (answer) => {
            setDialog(null)
            resolve(answer)
          }
        })
      ),
    []
  )
  const openTrackMenu = useCallback<OpenMenu>(
    (path, at) => {
      const paths = library.selection(path)
      const title = library.track(path)?.title ?? ''
      setMenu({
        at,
        entries: trackMenu(session, ask, paths),
        label: paths.length === 1 ? title : `${paths.length} tracks`
      })
    },
    [library, session, ask]
  )
  const openPlaylistMenu = (row: PlaylistRow, at: Point): void => {
    const entries = playlistMenu(session, ask, row)
    if (entries !== null) setMenu({ at, entries, label: row.name })
  }
  const own = view.playlists.filter((p) => p.own)
  const imported = view.playlists.filter((p) => !p.own)

  const playlistButton = (p: PlaylistRow): React.JSX.Element => (
    <button
      type="button"
      key={p.id}
      className={`${p.folder ? 'list-folder' : ''}${dropList === p.id ? ' drop-here' : ''}`}
      aria-current={view.playlist === p.id}
      aria-expanded={p.folder ? p.open : undefined}
      title={p.name}
      style={{ paddingLeft: 10 + p.depth * 14 }}
      onClick={() => library.openPlaylist(p.id)}
      onContextMenu={(ev) => {
        ev.preventDefault()
        openPlaylistMenu(p, { x: ev.clientX, y: ev.clientY })
      }}
      onKeyDown={(ev) => {
        if (ev.key !== 'ContextMenu' && !(ev.shiftKey && ev.key === 'F10')) return
        ev.preventDefault()
        ev.stopPropagation()
        const r = ev.currentTarget.getBoundingClientRect()
        openPlaylistMenu(p, { x: r.left + 24, y: r.bottom })
      }}
      // Tracks dragged from the list go into the user's own playlists.
      onDragOver={(ev) => {
        if (!p.own || p.folder || !ev.dataTransfer.types.includes(TRACKS_MIME)) return
        ev.preventDefault()
        ev.dataTransfer.dropEffect = 'copy'
        setDropList(p.id)
      }}
      onDragLeave={() => setDropList((was) => (was === p.id ? null : was))}
      onDrop={(ev) => {
        if (!p.own || p.folder || !ev.dataTransfer.types.includes(TRACKS_MIME)) return
        ev.preventDefault()
        ev.stopPropagation()
        setDropList(null)
        try {
          const paths: unknown = JSON.parse(ev.dataTransfer.getData(TRACKS_MIME))
          if (Array.isArray(paths))
            void library.addToPlaylist(
              p.id,
              paths.filter((x): x is string => typeof x === 'string')
            )
        } catch {
          // Not a list of tracks: ignore it
        }
      }}
    >
      <b>
        {p.folder ? <i aria-hidden="true">{p.open ? '▾ ' : '▸ '}</i> : null}
        {p.name}
      </b>
      {p.folder ? null : <span>{p.count.toLocaleString()}</span>}
    </button>
  )

  const onDrop = (ev: React.DragEvent): void => {
    ev.preventDefault()
    setDropping(false)
    const paths = [...ev.dataTransfer.files].map((f) => window.api.pathForFile(f))
    // A rekordbox export dropped here is imported; folders are added.
    const xml = paths.find((p) => p.toLowerCase().endsWith('.xml'))
    if (xml !== undefined) {
      layout.openSource('rekordbox')
      void library.importRekordbox(xml)
    }
    void window.api.library.add(paths.filter((p) => p !== xml))
  }

  return (
    <section
      className={`library${dropping ? ' dropping' : ''}${open ? '' : ' folded'}${tree ? '' : ' no-tree'}${open && queue.open ? ' queued' : ''}`}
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
      <SourceTabs session={session} />
      {open && tree ? (
        <nav className="folders" aria-label={SOURCES.find((s) => s.id === source)?.label}>
          {source === 'rekordbox' ? null : (
            <button
              type="button"
              aria-current={view.folder === null && view.playlist === null}
              onClick={() => library.openFolder(null)}
            >
              <b>All tracks</b> <span>{view.total.toLocaleString()}</span>
            </button>
          )}
          {source === 'collection' ? (
            <>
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
              <button
                type="button"
                className="add"
                onClick={() => void window.api.library.pickFolder()}
              >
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
              {view.anyPlayed ? (
                <button
                  type="button"
                  className="add"
                  title="Tracks played through the master in the last 12 hours show in blue"
                  onClick={() => library.clearPlayed()}
                >
                  Clear played marks
                </button>
              ) : null}
            </>
          ) : source === 'playlists' ? (
            <>
              {own.map(playlistButton)}
              <button type="button" className="add" onClick={() => void newPlaylist(session, ask)}>
                New playlist
              </button>
            </>
          ) : (
            <>
              {imported.map(playlistButton)}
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
            </>
          )}
        </nav>
      ) : null}
      {open ? <TrackList session={session} onMenu={openTrackMenu} /> : null}
      {open && queue.open && <UpNext session={session} />}
      {menu === null ? null : (
        <ContextMenu at={menu.at} entries={menu.entries} label={menu.label} onClose={closeMenu} />
      )}
      {dialog === null ? null : <LibraryDialog spec={dialog.spec} onDone={dialog.done} />}
    </section>
  )
}

function TrackList({ session, onMenu }: { session: Session; onMenu: OpenMenu }): React.JSX.Element {
  const { library } = session
  const view = useSyncExternalStore(library.subscribe, library.getView)
  const { decks } = useSyncExternalStore(session.subscribe, session.getView)
  const searchRef = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(1000)
  const [choices, setChoices] = useState(() => readColumns(localStorage.getItem(COLUMN_STORAGE)))
  const [columnMenu, setColumnMenu] = useState<Point | null>(null)
  const closeColumns = useCallback(() => setColumnMenu(null), [])
  const { columns, template, minWidth } = columnLayout(width, view.numbers !== null, choices)
  const saveColumns = (next: ColumnChoices): void => {
    localStorage.setItem(COLUMN_STORAGE, JSON.stringify(next))
    setChoices(next)
  }
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(list.current!)
    return () => observer.disconnect()
  }, [])
  const [win, setWin] = useState({ top: 0, height: 600 })
  const { rows, chosen } = view
  const picked = new Set(view.picked)
  // Keys on the decks right now, to mark the tracks that mix well with them.
  const [keysText, setKeysText] = useState('[]')
  useFrame(() => {
    setKeysText(JSON.stringify(deckKeys(session)))
    library.setReference(filterReference(session))
  })
  const wanted = JSON.parse(keysText) as DeckKey[]
  const [filtering, setFiltering] = useState(false)
  const filterCount = filtersOn(view.filter)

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
    // A row of the tracks either side stays in view, so the chosen one is never on the edge.
    const margin = Math.max(0, Math.min(ROW_H, (el.clientHeight - ROW_H) / 2))
    if (at * ROW_H - margin < el.scrollTop) el.scrollTop = at * ROW_H - margin
    else if ((at + 1) * ROW_H + margin > el.scrollTop + el.clientHeight)
      el.scrollTop = (at + 1) * ROW_H + margin - el.clientHeight
  }, [moves, library])

  // A different folder or search starts from the top.
  useEffect(() => {
    if (scroller.current !== null) scroller.current.scrollTop = 0
  }, [view.folder, view.query, view.sort])

  useEffect(() => {
    const onKey = (ev: KeyboardEvent): void => {
      if (
        ev.defaultPrevented ||
        (ev.target instanceof Element &&
          ev.target.closest(
            'select, textarea, [role=dialog], [contenteditable], input:not([type=search])'
          ))
      )
        return
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'f') {
        ev.preventDefault()
        searchRef.current?.select()
        return
      }
      if (
        (ev.metaKey || ev.ctrlKey) &&
        !ev.altKey &&
        !ev.shiftKey &&
        ev.key.toLowerCase() === 'a' &&
        ev.target !== searchRef.current
      ) {
        ev.preventDefault()
        if (!ev.repeat) library.selectAll()
        return
      }
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return
      // The menu key, or Shift+F10, opens the right-click menu of the chosen track.
      if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) {
        const { chosen } = library.view
        if (chosen === null) return
        ev.preventDefault()
        const row = scroller.current?.querySelector('.row.chosen') ?? scroller.current
        const r = row?.getBoundingClientRect()
        onMenu(chosen, { x: (r?.left ?? 0) + 40, y: r?.bottom ?? 0 })
        return
      }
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
  }, [library, session, onMenu])

  const first = Math.max(0, Math.floor(win.top / ROW_H) - SPARE_ROWS)
  const last = Math.min(rows.length, Math.ceil((win.top + win.height) / ROW_H) + SPARE_ROWS)

  return (
    <div className="list" ref={list}>
      <TipCard session={session} />
      {columnMenu && (
        <ContextMenu
          at={columnMenu}
          label="Library columns"
          onClose={closeColumns}
          entries={[
            ...COLUMNS.map((col) => ({
              label: col.label,
              checked: columns.includes(col),
              disabled: col.key === 'title',
              onSelect: () => saveColumns({ ...choices, [col.key]: !columns.includes(col) })
            })),
            'separator',
            { label: 'Restore default columns', onSelect: () => saveColumns({}) }
          ]}
        />
      )}
      <div className="search">
        <input
          ref={searchRef}
          type="search"
          placeholder="Search tracks"
          title="Search title, artist, album, genre, group, key or BPM (Ctrl or Cmd+F)"
          aria-label="Search tracks"
          value={view.query}
          onChange={(ev) => library.search(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key !== 'Escape') return
            library.search('')
            ev.currentTarget.blur()
          }}
        />
        <button
          type="button"
          className={`hw small${filterCount > 0 ? ' on c-grid' : ''}`}
          aria-expanded={filtering}
          title="Filter by genre, group, key, tempo, stars or colour"
          onClick={() => setFiltering(!filtering)}
        >
          {filterCount > 0 ? <span className="led" /> : null}
          Filter{filterCount > 0 ? ` ${filterCount}` : ''}
        </button>
        <span className="count">
          {view.picked.length > 1
            ? view.picked.length + ' selected'
            : rows.length === 1
              ? '1 track'
              : `${rows.length.toLocaleString()} tracks`}
        </span>
        {view.note === null ? null : (
          <span className="job" role="status">
            {view.note}
          </span>
        )}
        <button
          type="button"
          className="auto-cues"
          aria-pressed={library.autoCues}
          title="During analysis, fill empty hot cues A–D for Mix in, Fully in, Mix out and Fully out. For existing tracks, right-click and choose Generate mix cues."
          onClick={() => library.setAutoCues(!library.autoCues)}
        >
          <i aria-hidden="true" />
          Auto cues
        </button>
        <QueueButton session={session} />
      </div>
      {filtering ? <LibraryFilters session={session} view={view} /> : null}

      <div
        className="table"
        style={
          {
            '--columns': template,
            gridTemplateColumns: `minmax(${minWidth + 10}px, 1fr)`
          } as React.CSSProperties
        }
        role="table"
        aria-label="Tracks"
        aria-rowcount={rows.length}
      >
        <div
          className="row head"
          role="row"
          title="Right-click to choose columns"
          onContextMenu={(ev) => {
            ev.preventDefault()
            setColumnMenu({ x: ev.clientX, y: ev.clientY })
          }}
          onKeyDown={(ev) => {
            if (ev.key !== 'ContextMenu' && !(ev.shiftKey && ev.key === 'F10')) return
            ev.preventDefault()
            ev.stopPropagation()
            const rect = (ev.target as HTMLElement).getBoundingClientRect()
            setColumnMenu({ x: rect.left, y: rect.bottom })
          }}
        >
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
          {columns.map(({ key, label, numeric }) => (
            <span
              key={label}
              role="columnheader"
              className={key === 'title' ? 'title-head' : numeric ? 'num' : undefined}
              aria-sort={
                key !== view.sort.key || (view.numbers !== null && view.inOrder)
                  ? undefined
                  : view.sort.down
                    ? 'descending'
                    : 'ascending'
              }
            >
              {key === 'title' && (
                <button
                  type="button"
                  className="choose-columns"
                  aria-haspopup="menu"
                  aria-expanded={columnMenu !== null}
                  aria-label="Choose library columns"
                  title="Choose library columns"
                  onClick={(ev) => {
                    const rect = ev.currentTarget.getBoundingClientRect()
                    setColumnMenu({ x: rect.left, y: rect.bottom })
                  }}
                >
                  <svg
                    width="15"
                    height="14"
                    viewBox="0 0 16 14"
                    fill="none"
                    stroke="currentColor"
                    aria-hidden="true"
                  >
                    <rect x="1" y="1" width="14" height="12" rx="2" />
                    <path d="M6 1v12M10 1v12" />
                  </svg>
                </button>
              )}
              {key === 'art' || key === 'preview' ? (
                key === 'art' ? (
                  <span className="sr-only">{label}</span>
                ) : (
                  label
                )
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
                ? view.playlistOwn
                  ? 'This playlist is empty. Drag tracks onto its name, or right-click a track to add it.'
                  : 'This playlist is empty.'
                : view.folders.length === 0 && view.playlist === null
                  ? 'Add a music folder, or drop one here, and its tracks show up in this list.'
                  : filterCount > 0
                    ? 'No track passes all the filters. Turn one off to see more.'
                    : view.query !== ''
                      ? 'Nothing matches that search. Try fewer words, or press Esc to clear it.'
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
                  columns={columns}
                  session={session}
                  index={first + i}
                  number={view.numbers?.get(t.path) ?? null}
                  chosen={t.path === chosen}
                  picked={picked.has(t.path)}
                  played={t.playedAt !== null && t.playedAt >= view.playedSince}
                  onMenu={onMenu}
                  reorder={
                    view.playlistOwn && view.inOrder && view.playlist !== null
                      ? { list: view.playlist, next: rows[first + i + 1]?.path ?? null }
                      : null
                  }
                  mixes={mixesWith(t.key, wanted)}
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
  columns: typeof COLUMNS
  index: number
  /** Its place in the open playlist, or null outside playlists. */
  number: number | null
  chosen: boolean
  /** One of several tracks picked with Ctrl or Shift. */
  picked: boolean
  /** Heard through the master lately. */
  played: boolean
  onMenu: OpenMenu
  /** In one of the user's own playlists, in its own order: tracks dropped here move here. */
  reorder: { list: number; next: string | null } | null
  /** The decks its key goes with. */
  mixes: DeckId[]
  onDecks: DeckId[]
}): React.JSX.Element {
  const { track, session, index, number, chosen, picked, played, onMenu, reorder, mixes, onDecks } =
    props
  const { library } = session
  const missing = track.status === 'missing'
  /** Where dragged tracks would go: above or below this row. */
  const [dropAt, setDropAt] = useState<'above' | 'below' | null>(null)
  const half = (ev: React.DragEvent<HTMLElement>): 'above' | 'below' => {
    const r = ev.currentTarget.getBoundingClientRect()
    return ev.clientY < r.top + r.height / 2 ? 'above' : 'below'
  }
  function cell(key: ColumnKey): React.JSX.Element {
    switch (key) {
      case 'art':
        return (
          <span role="cell" className="art">
            <Cover session={session} track={track} />
          </span>
        )
      case 'preview':
        return (
          <span role="cell">
            <span className="track-preview">
              <Preview points={track.preview} />
              {track.durationSec &&
                session.hotCues(track.path)?.map(
                  (cue, i) =>
                    cue && (
                      <i
                        key={i}
                        title={'ABCDEFGH'[i] + ' · ' + cue.name + ' ' + lengthText(cue.sec)}
                        style={{
                          left: (100 * cue.sec) / track.durationSec! + '%',
                          background: cue.color ?? 'var(' + hotCueVar(i) + ')'
                        }}
                      />
                    )
                )}
            </span>
          </span>
        )
      case 'title':
        return (
          <span
            role="cell"
            className="title"
            title={
              missing
                ? `Not on this computer: ${track.path}`
                : [track.path, track.genre, ...track.groups].filter(Boolean).join(' · ')
            }
          >
            {onDecks.map((d) => (
              <b key={d} className="on-deck" title={`On deck ${LETTER[d]}`}>
                {LETTER[d]}
              </b>
            ))}
            {track.colour === null ? null : (
              <i
                className="tag-dot"
                style={{ '--tag': TRACK_COLOURS[track.colour].hex } as React.CSSProperties}
                title={`Colour: ${TRACK_COLOURS[track.colour].name}`}
              />
            )}
            <span>{track.title}</span>
            {played ? <em className="sr-only">Played</em> : null}
            {missing ? <em className="gone">Not found</em> : null}
            <span className="load-to" onDoubleClick={(ev) => ev.stopPropagation()}>
              <button
                type="button"
                aria-label={'Queue ' + track.title}
                title="Add to Up next (N). Shift-click to play next"
                onClick={(ev) => {
                  ev.stopPropagation()
                  session.enqueue(library.selection(track.path), ev.shiftKey)
                }}
              >
                +
              </button>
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
        )
      case 'bpm':
        return <Bpm track={track} />
      case 'key':
        return (
          <span role="cell" className="key">
            <KeyChip keyNum={track.key} decks={mixes} />
          </span>
        )
      case 'rating':
        return <Stars track={track} session={session} />
      case 'durationSec':
        return (
          <span role="cell" className="num dim">
            {lengthText(track.durationSec)}
          </span>
        )
      case 'year':
        return (
          <span role="cell" className="num dim">
            {track.year}
          </span>
        )
      case 'playedAt':
      case 'addedAt': {
        const at = key === 'addedAt' && missing ? null : track[key]
        return (
          <span
            role="cell"
            className="num dim"
            title={at === null ? undefined : new Date(at).toLocaleString()}
          >
            {at === null ? null : addedText(at)}
          </span>
        )
      }
      default: {
        const text = key === 'groups' ? track.groups.join(', ') : track[key]
        return (
          <span role="cell" className={`dim ${key}`} title={text}>
            {text}
          </span>
        )
      }
    }
  }
  return (
    <div
      className={`row${chosen ? ' chosen' : ''}${picked ? ' picked' : ''}${missing ? ' missing' : ''}${played ? ' played' : ''}${dropAt === null ? '' : ` drop-${dropAt}`}`}
      role="row"
      aria-rowindex={index + 1}
      aria-selected={chosen || picked}
      draggable
      onDragStart={(ev) => {
        // A deck takes the one dragged; a playlist takes every picked track.
        ev.dataTransfer.setData(TRACK_MIME, track.path)
        ev.dataTransfer.setData(TRACKS_MIME, JSON.stringify(library.selection(track.path)))
        ev.dataTransfer.effectAllowed = 'copyMove'
      }}
      onDragOver={(ev) => {
        if (reorder === null || !ev.dataTransfer.types.includes(TRACKS_MIME)) return
        ev.preventDefault()
        ev.dataTransfer.dropEffect = 'move'
        setDropAt(half(ev))
      }}
      onDragLeave={() => setDropAt(null)}
      onDragEnd={() => setDropAt(null)}
      onDrop={(ev) => {
        setDropAt(null)
        if (reorder === null || !ev.dataTransfer.types.includes(TRACKS_MIME)) return
        ev.preventDefault()
        ev.stopPropagation()
        try {
          const paths: unknown = JSON.parse(ev.dataTransfer.getData(TRACKS_MIME))
          if (!Array.isArray(paths)) return
          library.placeInPlaylist(
            reorder.list,
            paths.filter((x): x is string => typeof x === 'string'),
            half(ev) === 'above' ? track.path : reorder.next
          )
        } catch {
          // Not a list of tracks: ignore it
        }
      }}
      onClick={(ev) =>
        library.choose(
          track.path,
          ev.ctrlKey || ev.metaKey ? 'toggle' : ev.shiftKey ? 'range' : 'one'
        )
      }
      onContextMenu={(ev) => {
        ev.preventDefault()
        if (!library.view.picked.includes(track.path)) library.choose(track.path)
        onMenu(track.path, { x: ev.clientX, y: ev.clientY })
      }}
      onDoubleClick={() => !missing && session.loadToFreeDeck(track.path)}
    >
      {number === null ? null : (
        <span role="cell" className="num dim">
          {number}
        </span>
      )}
      {props.columns.map(({ key }) => (
        <Fragment key={key}>{cell(key)}</Fragment>
      ))}
    </div>
  )
}

/** A small padlock: the track's tempo and grid are locked. */
function LockMark(): React.JSX.Element {
  return (
    <svg className="lock-mark" viewBox="0 0 10 12" aria-label="Analysis locked" role="img">
      <title>Analysis locked</title>
      <path
        d="M2.5 5V3.5a2.5 2.5 0 0 1 5 0V5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <rect x="1" y="5" width="8" height="6.5" rx="1.2" fill="currentColor" />
    </svg>
  )
}

/** Stars, set with a click: clicking the number already set takes them away. */
function Stars({ track, session }: { track: LibraryTrack; session: Session }): React.JSX.Element {
  const missing = track.status === 'missing'
  return (
    <span role="cell" className="stars" aria-label={`${track.rating} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          type="button"
          key={n}
          tabIndex={-1}
          disabled={missing}
          className={n <= track.rating ? 'on' : undefined}
          aria-label={`${n} star${n === 1 ? '' : 's'}`}
          onClick={(ev) => {
            ev.stopPropagation()
            session.library.tag([track.path], { rating: track.rating === n ? 0 : n })
          }}
          onDoubleClick={(ev) => ev.stopPropagation()}
        >
          ★
        </button>
      ))}
    </span>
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
      {track.locked ? <LockMark /> : null}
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
