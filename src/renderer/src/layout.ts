// Which panels are on screen, and where.
//
// A tab is a set of areas stacked top to bottom: the deck panels, the library, or both.
// The deck panels sit in three columns (2026-12-17, Tim: the mixer runs up the middle between
// the decks, and the pads get their own place). Any panel can be dragged onto another to swap
// them, the edges between them drag to resize, panels can be hidden, and the whole arrangement
// can be locked so nothing moves by accident during a set.

export type PanelId = 'controller' | 'strips' | 'library'

export interface Tab {
  id: string
  label: string
  panels: PanelId[]
}

export const TABS: readonly Tab[] = [
  { id: 'controller', label: 'Controller', panels: ['controller'] },
  { id: 'library', label: 'Library', panels: ['strips', 'library'] },
  { id: 'both', label: 'Both', panels: ['controller', 'library'] }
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
const SPLIT_MIN = 0.3
const SPLIT_MAX = 0.75

export interface LayoutView {
  tab: string
  /** How much of the height the deck panels get when the library is showing too. */
  split: number
  arrangement: Arrangement
}

const hasLibrary = (id: string): boolean =>
  TABS.some((t) => t.id === id && t.panels.includes('library'))

export class Layout {
  view: LayoutView = { tab: 'controller', split: 0.55, arrangement: DEFAULT_ARRANGEMENT }
  /** The tab the browse knob's press goes to, and the one it goes back to. */
  private libraryTab = 'library'
  private otherTab = 'controller'
  private readonly listeners = new Set<() => void>()

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {
    try {
      const saved = JSON.parse(storage.getItem(LAYOUT_KEY) ?? '{}') as Partial<LayoutView>
      if (typeof saved.split === 'number')
        this.view = { ...this.view, split: clampSplit(saved.split) }
      const arrangement = readArrangement(saved.arrangement)
      if (arrangement !== null) this.view = { ...this.view, arrangement }
      if (TABS.some((t) => t.id === saved.tab)) this.show(saved.tab as string)
    } catch {
      // Unreadable: start with the usual layout
    }
  }

  show(tab: string): void {
    if (hasLibrary(tab)) this.libraryTab = tab
    else this.otherTab = tab
    this.set({ tab })
  }

  setSplit(split: number): void {
    this.set({ split: clampSplit(split) })
  }

  /** True when the library list is on screen. */
  libraryShown(): boolean {
    return hasLibrary(this.view.tab)
  }

  toggleLibrary(): void {
    this.show(hasLibrary(this.view.tab) ? this.otherTab : this.libraryTab)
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

function clampSplit(split: number): number {
  return Number.isFinite(split) ? Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, split)) : 0.55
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
