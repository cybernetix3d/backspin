// The least room each deck-area panel needs, so nothing can be dragged or squashed too
// small to use (2026-12-17, Tim: "if it's too small, we can't get all the functions on").
import type { Arrangement, DeckPanelId, DeckSize } from './layout'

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
 * too, the library gives way before the decks do.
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

/** The least height of the two waveforms, and of the decks under them, for each deck size. */
const WAVES_MIN: Record<DeckSize, number> = { compact: 84, line: 84, full: 100 }
export const COMPACT_H = 184
export const LINE_H = 48
/** The library's tabs when it is folded away: one row along the bottom. */
export const FOLDED_H = 34
const LIBRARY_MIN = 140

/**
 * The rows of the screen under the top bar: the waveforms and decks, the bar that resizes,
 * and the library. The decks never squash below what their controls need; the library gives
 * way. Extra height goes to the waveforms first, as the decks gain little from it.
 */
export function stageRows(
  size: DeckSize,
  top: number,
  open: boolean,
  a: Arrangement
): { stage: string; top: string } {
  const decks = { compact: COMPACT_H, line: LINE_H, full: deckAreaMin(a) }[size]
  // Shares in tens: if one row is held at its least height and the rest add up to under 1fr,
  // the grid leaves a gap at the bottom instead of filling it.
  const share = (part: number): string => `${Math.round(part * 1000) / 10}fr`
  const least = WAVES_MIN[size] + decks + STAGE_GAP
  return {
    stage: open
      ? `minmax(${least}px, ${share(top)}) 8px minmax(${LIBRARY_MIN}px, ${share(1 - top)})`
      : `minmax(${least}px, 1fr) ${FOLDED_H}px`,
    top: {
      compact: `minmax(${WAVES_MIN.compact}px, 10fr) minmax(${COMPACT_H}px, 6fr)`,
      line: `minmax(${WAVES_MIN.line}px, 1fr) ${LINE_H}px`,
      full: `minmax(${WAVES_MIN.full}px, 17vh) minmax(0, 1fr)`
    }[size]
  }
}

/** Between the waveforms and the decks. */
export const STAGE_GAP = 6
