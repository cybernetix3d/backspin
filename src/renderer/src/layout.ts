// What is on screen, and how the height is shared.
//
// Every view has the waveforms on top, the decks under them and the library at the bottom;
// views differ in how much of the decks they draw (2026-12-18, Tim: with a controller the
// on-screen decks took far too much room). The library is not a view: its sources are tabs
// down its left side, as in rekordbox, and it can be folded away in any view.
//
// The Full decks view has the deck panels in three columns (2026-12-17, Tim: the mixer runs
// up the middle between the decks, and the pads get their own place). Any panel there can be
// dragged onto another to swap them, the edges between them drag to resize, panels can be
// hidden, and the whole arrangement can be locked so nothing moves by accident during a set.

export type ViewId = 'performance' | 'browse' | 'waves' | 'full'

/** How the decks are drawn: slim with pads and a small mixer, one line each, or everything. */
export type DeckSize = 'compact' | 'line' | 'full'

export interface View {
  id: ViewId
  label: string
  hint: string
  decks: DeckSize
  /** The share of the height the waveforms and decks start with; the library has the rest. */
  top: number
}

export const VIEWS: readonly View[] = [
  {
    id: 'performance',
    label: 'Performance',
    hint: 'Slim decks, pads and mixer, with room for the track list. For playing on the controller',
    decks: 'compact',
    top: 0.4
  },
  {
    id: 'browse',
    label: 'Browse',
    hint: 'One line for each deck and the longest track list',
    decks: 'line',
    top: 0.22
  },
  {
    id: 'waves',
    label: 'Waves',
    hint: 'Tall waveforms, for mixing by eye',
    decks: 'line',
    top: 0.56
  },
  {
    id: 'full',
    label: 'Full decks',
    hint: 'Every control on screen, for playing without the controller',
    decks: 'full',
    top: 0.74
  }
]

/** The library's tabs, down its left side. */
export type SourceId = 'collection' | 'playlists' | 'rekordbox'

export const SOURCES: readonly { id: SourceId; label: string }[] = [
  { id: 'collection', label: 'Library' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'rekordbox', label: 'rekordbox' }
]

/** The panels in the deck area. */
export type DeckPanelId = 'deck-a' | 'deck-b' | 'pads-a' | 'pads-b' | 'mixer'

export const DECK_PANELS: Record<DeckPanelId, string> = {
  'deck-a': 'Deck A',
  'pads-a': 'Pads A',
  mixer: 'Mixer',
  'deck-b': 'Deck B',
  'pads-b': 'Pads B'
}

export interface Arrangement {
  /** Left, middle and right, each listing its panels top to bottom (hidden ones included). */
  columns: DeckPanelId[][]
  /** Each column's share of the width. */
  widths: number[]
  /** Each panel's share of its column's height. */
  sizes: Record<DeckPanelId, number>
  hidden: DeckPanelId[]
  locked: boolean
  /** Sizing one deck's side sizes the other side the same (2026-12-17, Tim). */
  mirror: boolean
}

export const DEFAULT_ARRANGEMENT: Arrangement = {
  columns: [['deck-a', 'pads-a'], ['mixer'], ['deck-b', 'pads-b']],
  widths: [1.2, 0.85, 1.2],
  sizes: {
    'deck-a': 1.15,
    'deck-b': 1.15,
    'pads-a': 1,
    'pads-b': 1,
    mixer: 1
  },
  hidden: [],
  locked: false,
  mirror: true
}

/** Each deck panel's twin on the other side, for mirrored sizing. */
const TWIN: Partial<Record<DeckPanelId, DeckPanelId>> = {
  'deck-a': 'deck-b',
  'deck-b': 'deck-a',
  'pads-a': 'pads-b',
  'pads-b': 'pads-a'
}

/** No column or panel shrinks below this share, so none can be dragged away to nothing. */
const SHARE_MIN = 0.3
const SHARE_MAX = 4

const LAYOUT_KEY = 'layout'
const TOP_MIN = 0.12
const TOP_MAX = 0.85

export interface LayoutView {
  mode: ViewId
  /** Each view's share of the height for the waveforms and decks. */
  tops: Record<ViewId, number>
  /** The views with the library folded away. */
  folded: ViewId[]
  /** The library tab that is open. */
  source: SourceId
  /** Whether that tab's folders or playlists show beside the track list. */
  tree: boolean
  arrangement: Arrangement
}

const START: LayoutView = {
  mode: 'performance',
  tops: Object.fromEntries(VIEWS.map((v) => [v.id, v.top])) as Record<ViewId, number>,
  // With every control on screen there is little room left for a list.
  folded: ['full'],
  source: 'collection',
  tree: true,
  arrangement: DEFAULT_ARRANGEMENT
}

export class Layout {
  view: LayoutView = START
  /** The view the browse knob's press goes back to. */
  private playing: ViewId = 'performance'
  private readonly listeners = new Set<() => void>()

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {
    try {
      this.view = readView(JSON.parse(storage.getItem(LAYOUT_KEY) ?? '{}'))
      if (this.view.mode !== 'browse') this.playing = this.view.mode
    } catch {
      // Unreadable: start with the usual layout
    }
  }

  show(mode: ViewId): void {
    if (mode !== 'browse') this.playing = mode
    // Browse is for the list, so it never opens without one.
    const folded = mode === 'browse' ? this.view.folded.filter((v) => v !== mode) : undefined
    this.set({ mode, ...(folded === undefined ? {} : { folded }) })
  }

  /** The browse knob's press: to the long track list, and back to the view before it. */
  toggleBrowse(): void {
    this.show(this.view.mode === 'browse' ? this.playing : 'browse')
  }

  /** Sizes the waveforms and decks of the view that is open. */
  setTop(top: number): void {
    const { mode, tops } = this.view
    this.set({ tops: { ...tops, [mode]: clampTop(top, tops[mode]) } })
  }

  /** True when the track list is on screen. */
  libraryShown(): boolean {
    return !this.view.folded.includes(this.view.mode)
  }

  /** Folds the library away in this view, or brings it back. */
  setLibraryShown(shown: boolean): void {
    const { mode, folded } = this.view
    const ids = VIEWS.map((v) => v.id)
    this.set({ folded: ids.filter((id) => (id === mode ? !shown : folded.includes(id))) })
  }

  /** A click on a library tab: opens it, or folds its tree away if it is open already. */
  clickSource(source: SourceId): void {
    const open = this.libraryShown() && this.view.source === source && this.view.tree
    if (open) this.set({ tree: false })
    else this.openSource(source)
  }

  /** Brings a library tab up with its tree, whatever was open. */
  openSource(source: SourceId): void {
    this.setLibraryShown(true)
    this.set({ source, tree: true })
  }

  /** Puts each panel where the other was. */
  swap(a: DeckPanelId, b: DeckPanelId): void {
    const { arrangement } = this.view
    if (a === b || arrangement.locked) return
    const columns = arrangement.columns.map((c) =>
      c.map((id) => (id === a ? b : id === b ? a : id))
    )
    this.arrange({ columns })
  }

  /**
   * `moved` is the outer column (0 or 2) being sized, which with mirroring on sets the
   * other outer column too. Without it, the one that changed most counts as moved.
   */
  setWidths(widths: number[], moved?: 0 | 2): void {
    const { locked, mirror, widths: was } = this.view.arrangement
    if (locked || widths.length !== 3) return
    let next = widths.map(clampShare)
    if (mirror) {
      // The outer column that moved sets both outer columns; the middle takes what is left.
      const total = next[0] + next[1] + next[2]
      const side = moved ?? (Math.abs(next[0] - was[0]) >= Math.abs(next[2] - was[2]) ? 0 : 2)
      const outer = next[side]
      const each = Math.min(outer, (total - SHARE_MIN) / 2)
      next = [each, total - 2 * each, each]
    }
    this.arrange({ widths: next })
  }

  setSizes(sizes: Partial<Record<DeckPanelId, number>>): void {
    const { locked, mirror } = this.view.arrangement
    if (locked) return
    const next = { ...this.view.arrangement.sizes }
    for (const [id, size] of Object.entries(sizes) as [DeckPanelId, number][]) {
      next[id] = clampShare(size)
      const twin = TWIN[id]
      if (mirror && twin !== undefined && !(twin in sizes)) next[twin] = next[id]
    }
    this.arrange({ sizes: next })
  }

  /** Turning mirroring on makes deck B's side match deck A's straight away. */
  setMirror(mirror: boolean): void {
    if (!mirror) {
      this.arrange({ mirror })
      return
    }
    const { widths, sizes } = this.view.arrangement
    const total = widths[0] + widths[1] + widths[2]
    const side = Math.min(widths[0], (total - SHARE_MIN) / 2)
    this.arrange({
      mirror,
      widths: [side, total - 2 * side, side],
      sizes: { ...sizes, 'deck-b': sizes['deck-a'], 'pads-b': sizes['pads-a'] }
    })
  }

  toggleHidden(id: DeckPanelId): void {
    const { hidden } = this.view.arrangement
    this.arrange({ hidden: hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id] })
  }

  setLocked(locked: boolean): void {
    this.arrange({ locked })
  }

  /** Back to the arrangement the app starts with, keeping the lock and mirror as they are. */
  resetArrangement(): void {
    const { locked, mirror } = this.view.arrangement
    this.arrange({ ...DEFAULT_ARRANGEMENT, locked, mirror })
  }

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
  getView = (): LayoutView => this.view

  private arrange(part: Partial<Arrangement>): void {
    this.set({ arrangement: { ...this.view.arrangement, ...part } })
  }

  private set(part: Partial<LayoutView>): void {
    this.view = { ...this.view, ...part }
    this.storage.setItem(LAYOUT_KEY, JSON.stringify(this.view))
    for (const cb of this.listeners) cb()
  }
}

function clampTop(top: number, otherwise: number): number {
  return Number.isFinite(top) ? Math.min(TOP_MAX, Math.max(TOP_MIN, top)) : otherwise
}

/** What was saved, with the usual layout for anything missing or from an older version. */
function readView(raw: unknown): LayoutView {
  if (typeof raw !== 'object' || raw === null) return START
  const saved = raw as Partial<LayoutView>
  const tops = { ...START.tops }
  for (const { id } of VIEWS) {
    const top: unknown = (saved.tops as Record<string, unknown> | undefined)?.[id]
    if (typeof top === 'number') tops[id] = clampTop(top, tops[id])
  }
  const { folded } = saved
  return {
    mode: VIEWS.find((v) => v.id === saved.mode)?.id ?? START.mode,
    tops,
    folded: Array.isArray(folded)
      ? VIEWS.map((v) => v.id).filter((id) => folded.includes(id))
      : START.folded,
    source: SOURCES.find((s) => s.id === saved.source)?.id ?? START.source,
    tree: saved.tree !== false,
    arrangement: readArrangement(saved.arrangement) ?? DEFAULT_ARRANGEMENT
  }
}

function clampShare(share: number): number {
  return Number.isFinite(share) ? Math.min(SHARE_MAX, Math.max(SHARE_MIN, share)) : 1
}

const IDS = Object.keys(DECK_PANELS) as DeckPanelId[]

/** A saved arrangement, or null if it is not one this version can use. */
function readArrangement(raw: unknown): Arrangement | null {
  if (typeof raw !== 'object' || raw === null) return null
  const a = raw as Partial<Arrangement>
  const columns = a.columns
  if (!Array.isArray(columns) || columns.length !== 3 || !columns.every(Array.isArray)) return null
  // Every panel exactly once, and nothing else.
  const all = columns.flat()
  if (all.length !== IDS.length || !IDS.every((id) => all.includes(id))) return null
  const widths =
    Array.isArray(a.widths) && a.widths.length === 3
      ? a.widths.map((w) => clampShare(Number(w)))
      : [...DEFAULT_ARRANGEMENT.widths]
  const sizes = { ...DEFAULT_ARRANGEMENT.sizes }
  for (const id of IDS) {
    const size = (a.sizes as Record<string, unknown> | undefined)?.[id]
    if (typeof size === 'number') sizes[id] = clampShare(size)
  }
  const hidden = Array.isArray(a.hidden) ? IDS.filter((id) => a.hidden?.includes(id)) : []
  const mirror = a.mirror !== false
  if (mirror) {
    // Saved before mirroring, or edited by hand: deck B's side follows deck A's.
    if (widths[0] !== widths[2]) {
      const total = widths[0] + widths[1] + widths[2]
      const side = Math.min(widths[0], (total - SHARE_MIN) / 2)
      widths.splice(0, 3, side, total - 2 * side, side)
    }
    sizes['deck-b'] = sizes['deck-a']
    sizes['pads-b'] = sizes['pads-a']
  }
  return {
    columns: columns as DeckPanelId[][],
    widths,
    sizes,
    hidden,
    locked: a.locked === true,
    mirror
  }
}
