// The library as the window sees it: the tracks, what is chosen and searched
// for, and the background analysis that fills in BPM and length.
import { decodeTrack, MAX_TRACK_SECONDS } from '../../audio/decode'
import PeaksWorker from '../../audio/peaks.worker?worker'
import type { PeaksReply, PeaksRequest } from '../../audio/peaks.worker'
import type { BeatGrid } from '../../audio/beatgrid'
import type { Bands } from '../../audio/bands'
import {
  folderRows,
  isInside,
  makePreview,
  PREVIEW_POINTS,
  matcher,
  searchText,
  sortTracks,
  tagNames,
  type Analysis,
  type FolderRow,
  type LibraryChange,
  type LibraryFolder,
  type LibraryTrack,
  type Playlist,
  type Sort,
  type SortKey,
  type TrackTags
} from '../../shared/library'
import { PLAYED_SHOWN_MS } from './played'
import { NO_FILTER, trackPasses, type Reference, type TrackFilter } from './trackFilter'
import { foldGrid, respaceGrid, toOwnGrid, withOwnGrid, type BpmRange } from './tempo'

const SORT_KEY = 'library-sort'
const ANALYSIS_RATE = 44100
/** A short rest between tracks, so analysis never hogs the computer. */
const ANALYSIS_REST_MS = 150
/** How long a note about something done stays up. */
const NOTE_MS = 5000
/** Played marks are looked at again this often, so old ones fade on their own. */
const PLAYED_CHECK_MS = 60 * 1000
const SORT_KEYS: SortKey[] = [
  'title',
  'artist',
  'bpm',
  'key',
  'genre',
  'groups',
  'playedAt',
  'path',
  'album',
  'year',
  'format',
  'durationSec',
  'addedAt',
  'rating'
]

/** A line in the playlist list: a playlist, or a folder of them that can be opened. */
export interface PlaylistRow {
  id: number
  name: string
  depth: number
  folder: boolean
  open: boolean
  count: number
  /** One of the user's own, which can be changed. */
  own: boolean
}

/** What analysis found in a file. */
interface Study {
  zoom?: Bands
  analysis: Analysis
  grid: BeatGrid | null
  /** Worked out from the sound, whatever the tags say. Null when not clear or not asked for. */
  key: number | null
}

export interface LibraryView {
  folders: FolderRow[]
  playlists: PlaylistRow[]
  total: number
  /** The folder being looked at, or null for all tracks. */
  folder: string | null
  /** The playlist being looked at, or null. Then `folder` is null too. */
  playlist: number | null
  /** The open playlist is one of the user's own. */
  playlistOwn: boolean
  /** In a playlist: true while it is in its own order, before a column is clicked. */
  inOrder: boolean
  /** Each row's place in the playlist, from 1, when a playlist is open. */
  numbers: Map<string, number> | null
  importing: boolean
  /** What the last import did, or why it failed. */
  importNote: string | null
  query: string
  sort: Sort
  /** What the list shows, in order. */
  rows: LibraryTrack[]
  chosen: string | null
  /** Tracks picked with Ctrl or Shift, in list order. Always includes `chosen`. */
  picked: string[]
  scanning: boolean
  /** Tracks still waiting for analysis. */
  waiting: number
  /** Tracks played after this time (in ms) are shown as played. */
  playedSince: number
  /** Some track in the library is shown as played. */
  anyPlayed: boolean
  /** What is being done, or was just done, to tracks from the right-click menu. */
  note: string | null
  /** Narrows the list down to what mixes. See trackFilter.ts. */
  filter: TrackFilter
  /** The deck the filters match against, or null with both empty. */
  reference: Reference | null
}

function savedSort(): Sort {
  try {
    const s = JSON.parse(localStorage.getItem(SORT_KEY) ?? '{}') as Partial<Sort>
    if (SORT_KEYS.includes(s.key as SortKey))
      return { key: s.key as SortKey, down: s.down === true }
  } catch {
    // Unreadable: use the usual order
  }
  return { key: 'title', down: false }
}

export class LibraryStore {
  autoCues = localStorage.getItem('auto-mix-cues') === 'on'
  onAnalyseCues: (
    path: string,
    bands: Bands,
    sampleRate: number,
    duration: number,
    grid: BeatGrid | null,
    updateOld: boolean
  ) => Promise<void> = async () => {}

  setAutoCues(on: boolean): void {
    this.autoCues = on
    localStorage.setItem('auto-mix-cues', on ? 'on' : 'off')
    this.patch({})
  }

  /** Existing tracks can be prepared without replacing their grid, tags or key. */
  async addMixCues(paths: string[], updateOld = false): Promise<void> {
    await this.job(paths, 'Finding mix cues for', async (t) => {
      const found = await this.study(t, false)
      return found !== null && this.writeCues(t, found, updateOld)
    })
  }

  private async writeCues(t: LibraryTrack, found: Study, updateOld = false): Promise<boolean> {
    if (
      !found.zoom ||
      !found.analysis.durationSec ||
      this.tracks.get(t.path)?.version !== t.version
    )
      return false
    try {
      await this.onAnalyseCues(
        t.path,
        found.zoom,
        ANALYSIS_RATE,
        found.analysis.durationSec,
        found.grid,
        updateOld
      )
      return true
    } catch {
      return false
    }
  }

  view: LibraryView = {
    folders: [],
    playlists: [],
    total: 0,
    folder: null,
    playlist: null,
    playlistOwn: false,
    inOrder: true,
    numbers: null,
    importing: false,
    importNote: null,
    query: '',
    sort: savedSort(),
    rows: [],
    chosen: null,
    picked: [],
    scanning: false,
    waiting: 0,
    playedSince: 0,
    anyPlayed: false,
    note: null,
    filter: NO_FILTER,
    reference: null
  }
  /** Counts choices made by key or knob, so the list knows to scroll to them. */
  moves = 0

  private readonly tracks = new Map<string, LibraryTrack>()
  private readonly covers = new Map<string, Promise<string | null>>()
  private readonly texts = new Map<string, string>()
  private roots: LibraryFolder[] = []
  private lists: Playlist[] = []
  /** Tracks in playlists whose files are not here. Shown in playlists only. */
  private readonly missing = new Map<string, LibraryTrack>()
  private readonly openLists = new Set<number>()
  private sorted: LibraryTrack[] | null = null
  private readonly listeners = new Set<() => void>()
  private redraw = 0
  private worker: Worker | null = null
  private analysing = false
  /** Jobs from the right-click menu running now. */
  private jobs = 0
  /** Waits its turn for the analysis worker, which does one track at a time. */
  private turn: Promise<unknown> = Promise.resolve()
  private using = 0
  /** Where a Shift-click range starts. */
  private anchor: string | null = null
  private noteTimer = 0
  /** Path and version of files that could not be opened this time. Tried again the next time the app starts. */
  private readonly skipped = new Set<string>()

  /** `busy` says when a deck is loading, which always goes first. */
  constructor(private readonly busy: () => boolean) {}

  async start(): Promise<void> {
    window.api.library.onChange((change) => this.apply(change))
    const { folders, tracks, playlists, missing } = await window.api.library.contents()
    this.apply({ folders, tracks, playlists, missing })
    void window.api.library.scan()
    window.setInterval(() => this.update(), PLAYED_CHECK_MS)
  }

  get isEmpty(): boolean {
    return this.tracks.size === 0
  }
  /** The address of a track's cover for the page to show, or null if it has none. */
  art(path: string): Promise<string | null> {
    const known = this.covers.get(path)
    if (known !== undefined) return known
    const cover = window.api.library
      .art(path)
      .then((data) =>
        data === null ? null : URL.createObjectURL(new Blob([data.slice()], { type: 'image/jpeg' }))
      )
      .catch(() => null)
    this.covers.set(path, cover)
    return cover
  }
  track(path: string): LibraryTrack | undefined {
    return this.tracks.get(path) ?? this.missing.get(path)
  }

  // ---- what is shown ----

  search(query: string): void {
    this.update({ query })
  }
  setFilter(part: Partial<TrackFilter>): void {
    this.update({ filter: { ...this.view.filter, ...part } })
  }
  clearFilter(): void {
    this.update({ filter: NO_FILTER })
  }
  /** The deck to match. Works the list out again only when a filter uses what changed. */
  setReference(reference: Reference | null): void {
    const was = this.view.reference
    if (was?.deck === reference?.deck && was?.key === reference?.key && was?.bpm === reference?.bpm)
      return
    const { filter } = this.view
    if (filter.keyMatch || filter.nearPct !== null) this.update({ reference })
    else this.view = { ...this.view, reference }
  }
  openFolder(folder: string | null): void {
    this.update({ folder, playlist: null })
  }
  /** Opens a playlist, or opens and closes a folder of them. */
  openPlaylist(id: number): void {
    const list = this.lists.find((p) => p.id === id)
    if (list === undefined) return
    if (list.folder) {
      if (!this.openLists.delete(id)) this.openLists.add(id)
      this.update()
    } else this.update({ playlist: id, folder: null, inOrder: true })
  }
  /** Back to the playlist's own order. */
  playlistOrder(): void {
    this.update({ inOrder: true })
  }
  sortBy(key: SortKey): void {
    const { sort, playlist, inOrder } = this.view
    // In a playlist the first click on a column sorts by it as it was last sorted.
    const keep = playlist !== null && inOrder && sort.key === key
    // Newest and most stars first; everything else from the top.
    const firstDown = key === 'addedAt' || key === 'playedAt' || key === 'rating'
    const next = keep ? sort : { key, down: sort.key === key ? !sort.down : firstDown }
    localStorage.setItem(SORT_KEY, JSON.stringify(next))
    this.sorted = null
    this.update({ sort: next, inOrder: false })
  }
  /** Asks for a rekordbox collection export, or takes the one given, and brings it in. */
  async importRekordbox(path?: string): Promise<void> {
    if (this.view.importing) return
    this.patch({ importing: true, importNote: null })
    const result = await window.api.library
      .importRekordbox(path)
      .catch(() => ({ error: 'Could not read that file' }))
    let note: string | null = null
    if (result !== null && 'error' in result) note = result.error
    else if (result !== null) {
      const away = result.tracks - result.found
      note =
        `${plural(result.playlists, 'playlist')} and ${plural(result.tracks, 'track')}` +
        ` with ${plural(result.hotCues, 'hot cue')}.` +
        (away > 0 ? ` ${plural(away, 'file')} not found on this computer.` : '') +
        (result.tempoChanges > 0
          ? ` ${plural(result.tempoChanges, 'track')} change tempo part way: Backspin finds their beat itself.`
          : '')
    }
    this.patch({ importing: false, importNote: note })
  }
  /**
   * Chooses a track. A toggle adds or takes it out of the picked tracks (Ctrl-click);
   * a range picks every track from the last one chosen (Shift-click).
   */
  choose(path: string, how: 'one' | 'toggle' | 'range' = 'one'): void {
    const { rows, picked } = this.view
    if (how === 'toggle') {
      const next = picked.includes(path) ? picked.filter((p) => p !== path) : [...picked, path]
      this.anchor = path
      const order = new Map(rows.map((t, i) => [t.path, i]))
      next.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
      return this.patch({ chosen: next.length > 0 ? path : null, picked: next })
    }
    const from = rows.findIndex((t) => t.path === this.anchor)
    const to = rows.findIndex((t) => t.path === path)
    if (how === 'range' && from >= 0 && to >= 0) {
      const range = rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((t) => t.path)
      return this.patch({ chosen: path, picked: range })
    }
    this.anchor = path
    this.patch({ chosen: path, picked: [path] })
  }
  /** Select the filtered list, including rows outside the virtual viewport. */
  selectAll(): void {
    const { rows, chosen } = this.view
    if (!rows.length) return
    const paths = new Set(rows.map((track) => track.path))
    this.anchor = chosen && paths.has(chosen) ? chosen : rows[0].path
    this.patch({ chosen: this.anchor, picked: [...paths] })
  }
  /** What a right-click on this track acts on: every picked track if it is one of them. */
  selection(path: string): string[] {
    const { picked } = this.view
    return picked.includes(path) ? picked : [path]
  }
  /** Moves the choice down the list, or up for a negative number. */
  move(steps: number): void {
    const { rows, chosen } = this.view
    if (rows.length === 0) return
    const at = rows.findIndex((t) => t.path === chosen)
    const to =
      at < 0
        ? steps > 0
          ? 0
          : rows.length - 1
        : Math.min(rows.length - 1, Math.max(0, at + steps))
    this.moves++
    this.anchor = rows[to].path
    this.patch({ chosen: rows[to].path, picked: [rows[to].path] })
  }

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
  getView = (): LibraryView => this.view

  private patch(part: Partial<LibraryView>): void {
    this.view = { ...this.view, ...part }
    for (const cb of this.listeners) cb()
  }

  /** Works out the list again. */
  private update(part: Partial<LibraryView> = {}): void {
    const next = { ...this.view, ...part }
    const all = (this.sorted ??= sortTracks([...this.tracks.values()], next.sort))
    const searched = matcher(next.query)
    const passes = trackPasses(next.filter, next.reference)
    const matches = (t: LibraryTrack): boolean =>
      passes(t) && searched(this.texts.get(t.path) ?? '')
    const { folder } = next
    const list = this.lists.find((p) => p.id === next.playlist && !p.folder)
    if (list === undefined) next.playlist = null
    let rows: LibraryTrack[]
    let numbers: Map<string, number> | null = null
    if (list !== undefined) {
      // In playlist order. A track that is in it twice is shown once, at its first place.
      numbers = new Map()
      const inList: LibraryTrack[] = []
      for (const path of list.tracks) {
        const t = this.track(path)
        if (t === undefined || numbers.has(path)) continue
        numbers.set(path, numbers.size + 1)
        inList.push(t)
      }
      rows = (next.inOrder ? inList : sortTracks(inList, next.sort)).filter(matches)
    } else {
      rows = all.filter((t) => (folder === null || isInside(t.path, folder)) && matches(t))
    }
    let waiting = 0
    for (const t of all) if (t.status === 'new' && !this.skipped.has(t.path + t.version)) waiting++
    const shown = new Set(rows.map((t) => t.path))
    const playedSince = Date.now() - PLAYED_SHOWN_MS
    this.patch({
      ...part,
      rows,
      waiting,
      playlist: next.playlist,
      playlistOwn: list?.source === 'own',
      numbers,
      total: all.length,
      folders: folderRows(this.roots, all, folder),
      playlists: this.playlistRows(),
      chosen: next.chosen !== null && shown.has(next.chosen) ? next.chosen : null,
      picked: next.picked.filter((p) => shown.has(p)),
      playedSince,
      anyPlayed: all.some((t) => t.playedAt !== null && t.playedAt >= playedSince)
    })
  }

  /** The playlist tree, with folders open where they were opened. */
  private playlistRows(): PlaylistRow[] {
    const rows: PlaylistRow[] = []
    const add = (parent: number | null, depth: number): void => {
      for (const p of this.lists) {
        if (p.parent !== parent) continue
        const open = this.openLists.has(p.id)
        const count = p.folder
          ? this.lists.filter((c) => c.parent === p.id).length
          : new Set(p.tracks).size
        rows.push({
          id: p.id,
          name: p.name,
          depth,
          folder: p.folder,
          open,
          count,
          own: p.source === 'own'
        })
        if (p.folder && open) add(p.id, depth + 1)
      }
    }
    add(null, 0)
    return rows
  }

  private apply(change: LibraryChange): void {
    if (change.folders !== undefined) this.roots = change.folders
    if (change.playlists !== undefined) this.lists = change.playlists
    if (change.missing !== undefined) {
      for (const path of this.missing.keys()) if (!this.tracks.has(path)) this.texts.delete(path)
      this.missing.clear()
      for (const t of change.missing) {
        this.missing.set(t.path, t)
        if (!this.tracks.has(t.path)) this.texts.set(t.path, searchText(t))
      }
    }
    for (const t of change.tracks ?? []) {
      if (this.tracks.get(t.path)?.version !== t.version) this.dropCover(t.path)
      this.tracks.set(t.path, t)
      this.texts.set(t.path, searchText(t))
    }
    for (const path of change.removed ?? []) {
      this.tracks.delete(path)
      this.dropCover(path)
      this.texts.delete(path)
    }
    if (change.tracks !== undefined || change.removed !== undefined) this.sorted = null
    if (change.scanning !== undefined) this.patch({ scanning: change.scanning })
    // A big scan reports many times a second; redraw a few times a second at most.
    if (this.redraw === 0) {
      this.redraw = window.setTimeout(() => {
        this.redraw = 0
        const { folder } = this.view
        const gone = folder !== null && !this.roots.some((r) => isInside(folder, r.path))
        this.update(gone ? { folder: null } : {})
        void this.analyse()
      }, 100)
    }
  }

  private dropCover(path: string): void {
    void this.covers.get(path)?.then((url) => url !== null && URL.revokeObjectURL(url))
    this.covers.delete(path)
  }

  // ---- the right-click menu and the playlist list ----

  markPlayed(path: string): void {
    void window.api.library.setPlayed(path)
  }
  clearPlayed(): void {
    void window.api.library.clearPlayed()
  }
  /** Returns the new playlist's id. */
  async createPlaylist(name: string, paths: string[] = [], open = false): Promise<number> {
    const id = await window.api.library.createPlaylist(name, paths)
    // The new list has come through apply() by now: changes are sent before the answer.
    if (open) this.update({ playlist: id, folder: null, inOrder: true })
    else if (paths.length > 0) this.say(`Added ${plural(paths.length, 'track')} to ${name.trim()}`)
    return id
  }
  renamePlaylist(id: number, name: string): void {
    void window.api.library.renamePlaylist(id, name)
  }
  deletePlaylist(id: number): void {
    void window.api.library.deletePlaylist(id)
  }
  async copyPlaylist(id: number): Promise<void> {
    const copy = await window.api.library.copyPlaylist(id)
    if (copy !== null) this.say('Copied to your playlists')
  }
  async addToPlaylist(id: number, paths: string[]): Promise<void> {
    const name = this.lists.find((p) => p.id === id)?.name ?? 'the playlist'
    const added = await window.api.library.addToPlaylist(id, paths)
    this.say(
      added === 0
        ? `Already in ${name}`
        : `Added ${plural(added, 'track')} to ${name}` +
            (added < paths.length
              ? `. ${plural(paths.length - added, 'was', 'were')} in it already`
              : '')
    )
  }
  /** Drag and drop inside a playlist: the tracks go just before `before`, or to the end. */
  placeInPlaylist(id: number, paths: string[], before: string | null): void {
    void window.api.library.placeInPlaylist(id, paths, before)
  }
  removeFromPlaylist(id: number, paths: string[]): void {
    void window.api.library.removeFromPlaylist(id, paths)
  }
  /** Include tags hidden by search or other filters, so more can always be selected. */
  tagOptions(field: 'genres' | 'groups'): string[] {
    const names: string[] = []
    for (const tracks of [this.tracks, this.missing]) {
      for (const track of tracks.values()) {
        if (field === 'genres') names.push(track.genre)
        else names.push(...track.groups)
      }
    }
    return tagNames(names).sort((a, b) => a.localeCompare(b))
  }

  tag(paths: string[], tags: TrackTags): void {
    void window.api.library.setTags(paths, tags).catch(() => this.say('Could not save tags'))
  }
  lock(paths: string[], locked: boolean): void {
    void window.api.library.setLocked(paths, locked)
  }
  removeTracks(paths: string[]): void {
    void window.api.library.removeTracks(paths)
  }
  async trash(paths: string[]): Promise<void> {
    const gone = await window.api.library.trash(paths).catch(() => 0)
    this.say(
      gone === paths.length
        ? `Moved ${plural(gone, 'file')} to the recycle bin`
        : `Could not move ${plural(paths.length - gone, 'file')} to the recycle bin`
    )
  }

  /**
   * Works out tempo, grid and key again, with the tempo pushed into `range` if one is given.
   * Locked tracks are left alone. Returns the tracks that changed.
   */
  async reanalyse(paths: string[], range: BpmRange | null): Promise<string[]> {
    const done: string[] = []
    await this.job(paths, 'Analysing', async (t) => {
      const found = await this.study(t, true)
      if (found === null) return false
      await window.api.library.saveAnalysis(t.path, t.version, found.analysis).catch(() => false)
      const grid = found.grid === null || range === null ? found.grid : foldGrid(found.grid, range)
      const ok = await window.api.library
        .setGrid(t.path, grid === null ? null : toOwnGrid(grid), found.key ?? undefined)
        .catch(() => false)
      if (ok) done.push(t.path)
      if (ok && this.autoCues) await this.writeCues(t, { ...found, grid })
      return ok
    })
    return done
  }

  /** Sets the tempo, keeping each track's first beat where it is. Returns the tracks that changed. */
  async setBpm(paths: string[], bpm: number): Promise<string[]> {
    const done: string[] = []
    await this.job(paths, 'Setting the BPM of', async (t) => {
      const grid = (await this.currentGrid(t)) ?? { bpm, firstBeatSec: 0 }
      const ok = await window.api.library
        .setGrid(t.path, toOwnGrid(respaceGrid(grid, bpm)))
        .catch(() => false)
      if (ok) done.push(t.path)
      return ok
    })
    return done
  }

  /** The grid a deck would use now, before any hand move. Null when it has none. */
  private async currentGrid(t: LibraryTrack): Promise<BeatGrid | null> {
    const own = await window.api.library.ownGrid(t.path).catch(() => null)
    if (own !== null && own.firstBeatSec !== null) return withOwnGrid(own, null)
    const rb = await window.api.library.rekordboxCues(t.path).catch(() => null)
    if (rb !== null && rb.bpm !== null && rb.firstBeatSec !== null) {
      return withOwnGrid(own, {
        bpm: rb.bpm,
        firstBeatSec: rb.firstBeatSec,
        firstBarSec: rb.firstBarSec ?? undefined
      })
    }
    return withOwnGrid(own, (await this.study(t, false))?.grid ?? null)
  }

  /** Runs `work` on each track that can be analysed, one after another, saying how far it has got. */
  private async job(
    paths: string[],
    doing: string,
    work: (t: LibraryTrack) => Promise<boolean>
  ): Promise<void> {
    const tracks = paths
      .map((p) => this.tracks.get(p))
      .filter((t): t is LibraryTrack => t !== undefined && !t.locked)
    const skipped = paths.length - tracks.length
    this.jobs++
    let failed = 0
    try {
      for (const [i, t] of tracks.entries()) {
        this.say(
          tracks.length === 1 ? `${doing} ${t.title}` : `${doing} ${i + 1} of ${tracks.length}`,
          true
        )
        while (this.busy()) await rest()
        if (!(await work(t))) failed++
      }
    } finally {
      this.jobs--
      this.release()
    }
    const parts = [
      failed === 0 ? 'Done' : `${plural(failed, 'track')} could not be read`,
      skipped > 0
        ? `${plural(skipped, 'locked track')} left as ${skipped === 1 ? 'it was' : 'they were'}`
        : ''
    ]
    this.say(parts.filter(Boolean).join('. '))
  }

  /** Shows a short note. One that says what is going on stays until the next. */
  private say(note: string, going = false): void {
    window.clearTimeout(this.noteTimer)
    this.patch({ note })
    if (!going) this.noteTimer = window.setTimeout(() => this.patch({ note: null }), NOTE_MS)
  }

  // ---- background analysis, one track at a time ----

  private next(): LibraryTrack | undefined {
    const wanted = (t: LibraryTrack): boolean =>
      t.status === 'new' && !this.skipped.has(t.path + t.version)
    // What is on screen first, then the rest.
    return this.view.rows.find(wanted) ?? [...this.tracks.values()].find(wanted)
  }

  private async analyse(): Promise<void> {
    if (this.analysing) return
    this.analysing = true
    for (let track = this.next(); track !== undefined; track = this.next()) {
      while (this.busy()) await rest()
      const found = await this.study(track, track.key === null)
      const result = found?.analysis ?? null
      const saved =
        result !== null &&
        (await window.api.library
          .saveAnalysis(track.path, track.version, result)
          .catch(() => false))
      // The saved track comes back through apply(), with rekordbox's tempo and key on top.
      // If it has not yet, mark it done so it is not picked again; never overwrite what came back.
      if (saved && result !== null && this.tracks.get(track.path) === track)
        this.tracks.set(track.path, { ...track, ...result })
      else this.skipped.add(track.path + track.version)
      if (saved && found && this.autoCues && !track.locked && found.zoom)
        await this.writeCues(track, found)
      await rest()
    }
    this.analysing = false
    this.release()
    this.update()
  }

  /** Null when the file could not be opened at all. */
  private async study(
    { path, durationSec, key }: LibraryTrack,
    wantKey: boolean
  ): Promise<Study | null> {
    // Unpacking hours of audio only to refuse it would freeze the screen for a moment.
    if (durationSec !== null && durationSec > MAX_TRACK_SECONDS) {
      return {
        analysis: { status: 'too-long', durationSec, bpm: null, key: null, preview: null },
        grid: null,
        key: null
      }
    }
    const bytes = await window.api.readFile(path).catch(() => null)
    if (bytes === null) return null
    const failed = { durationSec: null, bpm: null, key: null, preview: null }
    const decoded = await decodeTrack(new OfflineAudioContext(2, 1, ANALYSIS_RATE), bytes)
    if (!decoded.ok)
      return { analysis: { ...failed, status: decoded.reason }, grid: null, key: null }
    const peaks = await this.peaks(decoded.channels, wantKey).catch(() => null)
    if (peaks === null)
      return { analysis: { ...failed, status: 'unreadable' }, grid: null, key: null }
    return {
      analysis: {
        status: 'ready',
        durationSec: decoded.durationSec,
        bpm: peaks.grid?.bpm ?? null,
        key: key ?? peaks.key,
        preview: makePreview(peaks.overview)
      },
      grid: peaks.grid,
      zoom: peaks.zoom,
      key: peaks.key
    }
  }

  /** The worker does one track at a time, for background analysis and the menu alike. */
  private peaks(channels: Float32Array[], wantKey: boolean): Promise<PeaksReply> {
    this.using++
    const run = this.turn.then(() => this.peaksNow(channels, wantKey))
    this.turn = run.catch(() => undefined)
    return run.finally(() => {
      this.using--
      this.release()
    })
  }

  /** Lets the worker go when nothing needs it. */
  private release(): void {
    if (this.analysing || this.jobs > 0 || this.using > 0) return
    this.worker?.terminate()
    this.worker = null
  }

  private peaksNow(channels: Float32Array[], wantKey: boolean): Promise<PeaksReply> {
    const worker = (this.worker ??= new PeaksWorker())
    return new Promise((resolve, reject) => {
      worker.onmessage = (ev: MessageEvent<PeaksReply>): void => resolve(ev.data)
      worker.onerror = (): void => {
        worker.terminate()
        this.worker = null
        reject(new Error('analysis failed'))
      }
      const req: PeaksRequest = {
        id: 0,
        channels,
        sampleRate: ANALYSIS_RATE,
        zoomSamplesPerBucket: 1024,
        overviewPoints: PREVIEW_POINTS,
        wantKey
      }
      worker.postMessage(
        req,
        channels.map((c) => c.buffer as ArrayBuffer)
      )
    })
  }
}

function rest(): Promise<void> {
  return new Promise((r) => setTimeout(r, ANALYSIS_REST_MS))
}

const plural = (n: number, word: string, many = `${word}s`): string =>
  `${n.toLocaleString()} ${n === 1 ? word : many}`
