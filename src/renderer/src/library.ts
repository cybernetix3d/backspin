// The library as the window sees it: the tracks, what is chosen and searched
// for, and the background analysis that fills in BPM and length.
import { decodeTrack, MAX_TRACK_SECONDS } from '../../audio/decode'
import PeaksWorker from '../../audio/peaks.worker?worker'
import type { PeaksReply, PeaksRequest } from '../../audio/peaks.worker'
import {
  folderRows,
  isInside,
  makePreview,
  PREVIEW_POINTS,
  matcher,
  searchText,
  sortTracks,
  type Analysis,
  type FolderRow,
  type LibraryChange,
  type LibraryFolder,
  type LibraryTrack,
  type Sort,
  type SortKey
} from '../../shared/library'

const SORT_KEY = 'library-sort'
const ANALYSIS_RATE = 44100
/** A short rest between tracks, so analysis never hogs the computer. */
const ANALYSIS_REST_MS = 150
const SORT_KEYS: SortKey[] = [
  'title',
  'artist',
  'bpm',
  'key',
  'genre',
  'album',
  'year',
  'format',
  'durationSec',
  'addedAt'
]

export interface LibraryView {
  folders: FolderRow[]
  total: number
  /** The folder being looked at, or null for all tracks. */
  folder: string | null
  query: string
  sort: Sort
  /** What the list shows, in order. */
  rows: LibraryTrack[]
  chosen: string | null
  scanning: boolean
  /** Tracks still waiting for analysis. */
  waiting: number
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
  view: LibraryView = {
    folders: [],
    total: 0,
    folder: null,
    query: '',
    sort: savedSort(),
    rows: [],
    chosen: null,
    scanning: false,
    waiting: 0
  }
  /** Counts choices made by key or knob, so the list knows to scroll to them. */
  moves = 0

  private readonly tracks = new Map<string, LibraryTrack>()
  private readonly covers = new Map<string, Promise<string | null>>()
  private readonly texts = new Map<string, string>()
  private roots: LibraryFolder[] = []
  private sorted: LibraryTrack[] | null = null
  private readonly listeners = new Set<() => void>()
  private redraw = 0
  private worker: Worker | null = null
  private analysing = false
  /** Path and version of files that could not be opened this time. Tried again the next time the app starts. */
  private readonly skipped = new Set<string>()

  /** `busy` says when a deck is loading, which always goes first. */
  constructor(private readonly busy: () => boolean) {}

  async start(): Promise<void> {
    window.api.library.onChange((change) => this.apply(change))
    const { folders, tracks } = await window.api.library.contents()
    this.apply({ folders, tracks })
    void window.api.library.scan()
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
    return this.tracks.get(path)
  }

  // ---- what is shown ----

  search(query: string): void {
    this.update({ query })
  }
  openFolder(folder: string | null): void {
    this.update({ folder })
  }
  sortBy(key: SortKey): void {
    const { sort } = this.view
    const next = { key, down: sort.key === key ? !sort.down : key === 'addedAt' }
    localStorage.setItem(SORT_KEY, JSON.stringify(next))
    this.sorted = null
    this.update({ sort: next })
  }
  choose(path: string): void {
    this.patch({ chosen: path })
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
    this.patch({ chosen: rows[to].path })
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
    const matches = matcher(next.query)
    const { folder } = next
    const rows = all.filter(
      (t) => (folder === null || isInside(t.path, folder)) && matches(this.texts.get(t.path) ?? '')
    )
    let waiting = 0
    for (const t of all) if (t.status === 'new' && !this.skipped.has(t.path + t.version)) waiting++
    this.patch({
      ...part,
      rows,
      waiting,
      total: all.length,
      folders: folderRows(this.roots, all, folder),
      chosen: rows.some((t) => t.path === next.chosen) ? next.chosen : null
    })
  }

  private apply(change: LibraryChange): void {
    if (change.folders !== undefined) this.roots = change.folders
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
      const result = await this.analyseOne(track)
      const saved =
        result !== null &&
        (await window.api.library
          .saveAnalysis(track.path, track.version, result)
          .catch(() => false))
      // The saved track comes back through apply(); until then, do not pick it again.
      if (saved && result !== null) this.tracks.set(track.path, { ...track, ...result })
      else this.skipped.add(track.path + track.version)
      await rest()
    }
    this.analysing = false
    this.worker?.terminate()
    this.worker = null
    this.update()
  }

  /** Null when the file could not be opened at all. */
  private async analyseOne({ path, durationSec, key }: LibraryTrack): Promise<Analysis | null> {
    // Unpacking hours of audio only to refuse it would freeze the screen for a moment.
    if (durationSec !== null && durationSec > MAX_TRACK_SECONDS) {
      return { status: 'too-long', durationSec, bpm: null, key: null, preview: null }
    }
    const bytes = await window.api.readFile(path).catch(() => null)
    if (bytes === null) return null
    const failed = { durationSec: null, bpm: null, key: null, preview: null }
    const decoded = await decodeTrack(new OfflineAudioContext(2, 1, ANALYSIS_RATE), bytes)
    if (!decoded.ok) return { ...failed, status: decoded.reason }
    const peaks = await this.peaks(decoded.channels, key === null).catch(() => null)
    if (peaks === null) return { ...failed, status: 'unreadable' }
    return {
      status: 'ready',
      durationSec: decoded.durationSec,
      bpm: peaks.grid?.bpm ?? null,
      key: key ?? peaks.key,
      preview: makePreview(peaks.overview)
    }
  }

  private peaks(channels: Float32Array[], wantKey: boolean): Promise<PeaksReply> {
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
