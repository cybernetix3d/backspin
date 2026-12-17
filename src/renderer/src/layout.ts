// Which panels are on screen. A panel is one self-contained part of the app; a
// tab is a set of panels, stacked top to bottom. To add a panel, name it here
// and draw it in Panels.tsx.

export type PanelId = 'controller' | 'library'

export interface Tab {
  id: string
  label: string
  panels: PanelId[]
}

export const TABS: readonly Tab[] = [
  { id: 'controller', label: 'Controller', panels: ['controller'] },
  { id: 'library', label: 'Library', panels: ['library'] },
  { id: 'both', label: 'Both', panels: ['controller', 'library'] }
]

const LAYOUT_KEY = 'layout'
const SPLIT_MIN = 0.3
const SPLIT_MAX = 0.75

export interface LayoutView {
  tab: string
  /** How much of the height the top panel gets when two are showing. */
  split: number
}

const hasLibrary = (id: string): boolean => TABS.some((t) => t.id === id && t.panels.includes('library'))

export class Layout {
  view: LayoutView = { tab: 'controller', split: 0.55 }
  /** The tab the browse knob goes to, and the one it goes back to. */
  private libraryTab = 'library'
  private otherTab = 'controller'
  private readonly listeners = new Set<() => void>()

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {
    try {
      const saved = JSON.parse(storage.getItem(LAYOUT_KEY) ?? '{}') as Partial<LayoutView>
      if (typeof saved.split === 'number') this.view = { ...this.view, split: clampSplit(saved.split) }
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

  /** Brings the library up. True if it was already showing. */
  showLibrary(): boolean {
    if (hasLibrary(this.view.tab)) return true
    this.show(this.libraryTab)
    return false
  }

  toggleLibrary(): void {
    this.show(hasLibrary(this.view.tab) ? this.otherTab : this.libraryTab)
  }

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
  getView = (): LayoutView => this.view

  private set(part: Partial<LayoutView>): void {
    this.view = { ...this.view, ...part }
    this.storage.setItem(LAYOUT_KEY, JSON.stringify(this.view))
    for (const cb of this.listeners) cb()
  }
}

function clampSplit(split: number): number {
  return Number.isFinite(split) ? Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, split)) : 0.55
}
