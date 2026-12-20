// What the screen says about build pads: their names and the countdown to an armed build's drop.
import { BEATS_PER_BAR } from '../../audio/beatgrid'
import type { BuildView } from '../../controller/build'
import type { BuildRecipe } from '../../shared/build'

const label = (recipe: BuildRecipe): string => recipe.name?.trim() || recipe.kind.toUpperCase()

/** The PAD FX 2 program name and length in bars, e.g. "RISER 16". */
export const buildName = (recipe: BuildRecipe): string => `${label(recipe)} ${recipe.bars}`

const barsText = (n: number): string => `${n} bar${n === 1 ? '' : 's'}`
/** Whole bars, counting part of a bar as one. The small allowance keeps an exact bar from rounding up. */
const barsUntil = (seconds: number, barSec: number): number =>
  Math.max(1, Math.ceil(seconds / barSec - 1e-6))

/**
 * The deck strip's line for an armed build: "BUILD 8 · starts in 6 bars" while it waits,
 * then "BUILD · 3 bars" to the drop once it plays. `bpm` is the track's own, unchanged by tempo,
 * since the positions are in the track's seconds.
 */
export function buildCountdown(view: BuildView, positionSec: number, bpm: number): string | null {
  const armed = view.armed
  if (armed === null) return null
  const barSec = (BEATS_PER_BAR * 60) / bpm
  if (!view.building && positionSec < armed.startSec) {
    return `${buildName(armed.recipe)} · starts in ${barsText(barsUntil(armed.startSec - positionSec, barSec))}`
  }
  return `${label(armed.recipe)} · ${barsText(barsUntil(armed.dropSec - positionSec, barSec))}`
}
