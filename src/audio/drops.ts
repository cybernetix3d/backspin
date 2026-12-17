// Guesses where a track's drops are: the beat where the bass comes back in after a quiet
// stretch, and stays. Drops sit on beats, not bar lines: an imported grid's bar lines can be a beat
// or two off while its beats are right, and the drop has to land on the kick.

import { barStart, BEATS_PER_BAR, type BeatGrid } from './beatgrid'

/** The typical loud level of a track: this share of its bars are quieter. */
export const LOUD_PERCENTILE = 0.6
/** The bars before a drop count as quiet when their bass is under this share of the bass after it. */
export const QUIET_RATIO = 1 / 3
/** How many bars of bass must follow a drop. */
export const AFTER_BARS = 8
/** How many bars of quiet must come before a drop. */
export const BEFORE_BARS = 4
/** Drops closer together than this are one drop, give or take a bar. */
export const MIN_GAP_BARS = 32
/**
 * Near a beat that passes, a beat may be the drop with only this share of the loud level after it:
 * the first beat of a drop is often a little softer than the rest.
 */
export const NEAR_LOUD = 0.9

/**
 * Where the bass comes back in, in seconds, earliest first. A drop is found where a beat has a quiet
 * stretch of BEFORE_BARS before it and a loud stretch of AFTER_BARS after it, both inside the track.
 * That beat may be a beat late, or up to AFTER_BARS early when the drop is much louder than the rest
 * of the track, so the drop is the beat from a bar before it to AFTER_BARS after it where the bass
 * steps up most from the beat before to the beat after, among those with a quiet stretch before and
 * nearly loud bass after. Drops are MIN_GAP_BARS apart, less a bar.
 * `low` is the bass level of the track in buckets of `secPerBucket` seconds.
 */
export function findDrops(low: Float32Array, secPerBucket: number, grid: BeatGrid, durationSec: number): number[] {
  const beat = 60 / grid.bpm
  const bar = beat * BEATS_PER_BAR

  // Running totals, so the average bass over any stretch is quick to get.
  const total = new Float64Array(low.length + 1)
  for (let i = 0; i < low.length; i++) total[i + 1] = total[i] + low[i]
  const average = (fromSec: number, toSec: number): number => {
    const a = Math.min(low.length, Math.max(0, Math.round(fromSec / secPerBucket)))
    const b = Math.min(low.length, Math.max(0, Math.round(toSec / secPerBucket)))
    return b > a ? (total[b] - total[a]) / (b - a) : 0
  }

  // The average bass of every whole bar, and the typical loud level among them.
  const origin = barStart(grid)
  const bars: number[] = []
  for (let t = origin - Math.floor(origin / bar) * bar; t + bar <= durationSec + 1e-6; t += bar) {
    bars.push(average(t, t + bar))
  }
  if (bars.length === 0) return []
  const sorted = [...bars].sort((a, b) => a - b)
  const loud = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * LOUD_PERCENTILE))]

  /**
   * At least `share` of the loud level of bass after the beat, a quiet stretch before it, and both
   * stretches inside the track.
   */
  const passes = (t: number, share: number): boolean => {
    if (t - BEFORE_BARS * bar < -1e-6 || t + AFTER_BARS * bar > durationSec + 1e-6) return false
    const after = average(t, t + AFTER_BARS * bar)
    if (after < loud * share * (1 - 1e-9)) return false
    return average(t - BEFORE_BARS * bar, t) < after * QUIET_RATIO
  }
  /** How much the bass goes up from the beat before to the beat after. */
  const step = (t: number): number => average(t, t + beat) - average(t - beat, t)

  const drops: number[] = []
  /** Far enough after the last drop. A bar short is allowed: one a beat late must not push the next. */
  const clear = (t: number): boolean => {
    const last = drops[drops.length - 1]
    return last === undefined || t - last >= (MIN_GAP_BARS - 1) * bar - 1e-6
  }
  const first = Math.ceil((BEFORE_BARS * bar - grid.firstBeatSec) / beat - 1e-9)
  for (let k = first; ; k++) {
    const t = grid.firstBeatSec + k * beat
    if (t + AFTER_BARS * bar > durationSec + 1e-6) break
    if (!clear(t) || !passes(t, 1)) continue
    // The first beat that passes may be off: a beat late, or, before a very loud drop, as much as
    // AFTER_BARS early (its bass after is enough once the drop is inside it). The drop is the biggest
    // step up from a bar before it to AFTER_BARS after it; the earliest, if two are the same.
    let best: number | null = null
    for (let j = k - BEATS_PER_BAR; j <= k + AFTER_BARS * BEATS_PER_BAR; j++) {
      const u = grid.firstBeatSec + j * beat
      if (!clear(u) || !passes(u, NEAR_LOUD)) continue
      if (best === null || step(u) > step(best) + 1e-9) best = u
    }
    drops.push(best ?? t)
  }
  return drops
}
