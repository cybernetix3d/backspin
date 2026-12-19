// What goes in a right-click menu, and where it goes so it stays on screen.

export interface MenuAction {
  label: string
  onSelect?: () => void
  disabled?: boolean
  /** Something that cannot be undone from the app. */
  danger?: boolean
  /** Opens a menu of its own to the side. */
  submenu?: MenuEntry[]
  /** A colour shown before the label, for colour tags. */
  swatch?: string
  /** Marks the one that is set now. */
  current?: boolean
  /** A checkbox keeps the menu open for more changes. */
  checked?: boolean
}
export type MenuEntry = MenuAction | 'separator'

export interface Point {
  x: number
  y: number
}
export interface Size {
  width: number
  height: number
}
export interface Box {
  left: number
  right: number
  top: number
}

/** Space kept between a menu and the edge of the window. */
const EDGE = 6

/** Where a menu opened at `at` goes: below and right of it, or flipped where there is no room. */
export function placeMenu(at: Point, size: Size, view: Size): Point {
  const x =
    at.x + size.width + EDGE <= view.width
      ? at.x
      : Math.max(EDGE, Math.min(at.x - size.width, view.width - size.width - EDGE))
  const y =
    at.y + size.height + EDGE <= view.height
      ? at.y
      : Math.max(EDGE, Math.min(at.y - size.height, view.height - size.height - EDGE))
  return { x, y }
}

/** Where a submenu goes: beside its item, on the right unless there is no room there. */
export function placeSubmenu(item: Box, size: Size, view: Size): Point {
  const x =
    item.right + size.width + EDGE <= view.width
      ? item.right
      : Math.max(EDGE, item.left - size.width)
  const y = Math.max(EDGE, Math.min(item.top - EDGE, view.height - size.height - EDGE))
  return { x, y }
}
