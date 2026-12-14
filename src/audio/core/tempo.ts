/** Tempo fader ranges, as a fraction of normal speed. 1.0 is "wide". */
export type TempoRange = 0.06 | 0.1 | 0.16 | 1.0

/**
 * Tempo fader position to playback rate.
 * `fader01` is 0 with the fader at the top, 1 at the bottom, 0.5 centred.
 * Top is slower, bottom is faster (the Pioneer convention).
 */
export function faderToRate(fader01: number, range: TempoRange): number {
  const f = Math.min(1, Math.max(0, fader01))
  return 1 + (f - 0.5) * 2 * range
}
