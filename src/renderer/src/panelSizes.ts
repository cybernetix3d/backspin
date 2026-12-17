// The least room each deck-area panel needs, so nothing can be dragged or squashed too
// small to use (2026-12-17, Tim: "if it's too small, we can't get all the functions on").
import type { Arrangement, DeckPanelId } from './layout'

/** The gap between panels, which is also what is dragged to resize them. */
export const EDGE = 10

export const MIN_W: Record<DeckPanelId, number> = {
  'deck-a': 420,
  'deck-b': 420,
  'pads-a': 250,
  'pads-b': 250,
  mixer: 300
}

/** A deck panel's rows also never shrink past their own contents. */
export const MIN_H: Record<DeckPanelId, number> = {
  'deck-a': 230,
  'deck-b': 230,
  'pads-a': 160,
  'pads-b': 160,
  mixer: 380
}

/** About how tall a deck panel's title, buttons and transport are at their smallest. */
const DECK_CONTENT_H = 330

/**
 * The least height the deck area needs for its tallest column. With the library open
 * too (the Both tab), the library gives way before the decks do.
 */
export function deckAreaMin(a: Arrangement): number {
  const tallest = a.columns.map((col) => {
    const ids = col.filter((id) => !a.hidden.includes(id))
    if (ids.length === 0) return 0
    const own = ids.map((id) => (id.startsWith('deck') ? DECK_CONTENT_H : MIN_H[id]))
    return own.reduce((sum, h) => sum + h, 0) + (ids.length - 1) * EDGE
  })
  return Math.max(...tallest)
}
