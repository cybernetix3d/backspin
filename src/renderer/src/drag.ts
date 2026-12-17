// Mouse dragging for the drawn knobs and faders, a backup for when the controller is not to hand.
// A drag moves the control from where it is, so a click never makes it jump.
import type { PointerEvent, SVGProps } from 'react'

/** Which way the pointer moves to turn the value up. */
export type Direction = 'up' | 'down' | 'right'

export interface Drag {
  value: () => number
  change: (value: number) => void
  direction: Direction
  /** How far the pointer moves, in drawing units, to go from 0 to 1. */
  span: number
  /** Where a double click puts it back to. */
  reset?: number
}

interface Held {
  at: number
  value: number
  /** Screen pixels per drawing unit. */
  scale: number
}

const held = new WeakMap<Element, Held>()

const along = (ev: PointerEvent, direction: Direction): number =>
  direction === 'right' ? ev.clientX : ev.clientY

/** The value after the pointer has moved `pixels` along its axis since the drag began. */
export function dragged(
  start: number,
  pixels: number,
  scale: number,
  span: number,
  direction: Direction
): number {
  const moved = pixels / (scale || 1) / span
  const value = start + (direction === 'up' ? -moved : moved)
  return Math.min(1, Math.max(0, value))
}

/** The class that gives a draggable control its cursor. */
export const dragClass = (direction: Direction): string =>
  direction === 'right' ? 'drag sideways' : 'drag upright'

/** Pointer handlers to spread on a drawn control. */
export function dragProps(d: Drag): SVGProps<SVGGElement> {
  return {
    onPointerDown(ev) {
      if (ev.button !== 0) return
      ev.preventDefault()
      ev.currentTarget.setPointerCapture(ev.pointerId)
      const ctm = ev.currentTarget.getScreenCTM()
      held.set(ev.currentTarget, {
        at: along(ev, d.direction),
        value: d.value(),
        scale: ctm === null ? 1 : Math.hypot(ctm.a, ctm.b)
      })
    },
    onPointerMove(ev) {
      const h = held.get(ev.currentTarget)
      if (h === undefined || !ev.currentTarget.hasPointerCapture(ev.pointerId)) return
      d.change(dragged(h.value, along(ev, d.direction) - h.at, h.scale, d.span, d.direction))
    },
    onPointerUp(ev) {
      held.delete(ev.currentTarget)
    },
    onPointerCancel(ev) {
      held.delete(ev.currentTarget)
    },
    onDoubleClick() {
      if (d.reset !== undefined) d.change(d.reset)
    }
  }
}
