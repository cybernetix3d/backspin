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
/** Drops closer together than this are one drop. */
export const MIN_GAP_BARS = 32

/**
 * Where the bass comes back in, in seconds, earliest first. Each is a beat with a quiet stretch of
 * BEFORE_BARS before it and a loud stretch of AFTER_BARS after it, both inside the track. A beat or
 * two early often passes too, so of the beats that pass within BEFORE_BARS of the first, the one
 * where the bass steps up most from the beat before to the beat after is the drop.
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

  /** Loud bass after the beat, a quiet stretch before it, and both windows inside the track. */
  const passes = (t: number): boolean => {
    if (t - BEFORE_BARS * bar < -1e-6 || t + AFTER_BARS * bar > durationSec + 1e-6) return false
    const after = average(t, t + AFTER_BARS * bar)
    if (after < loud * (1 - 1e-9)) return false
    return average(t - BEFORE_BARS * bar, t) < after * QUIET_RATIO
  }
  /** How much the bass goes up from the beat before to the beat after. */
  const step = (t: number): number => average(t, t + beat) - average(t - beat, t)

  const drops: number[] = []
  const first = Math.ceil((BEFORE_BARS * bar - grid.firstBeatSec) / beat - 1e-9)
  for (let k = first; ; k++) {
    const t = grid.firstBeatSec + k * beat
    if (t + AFTER_BARS * bar > durationSec + 1e-6) break
    const last = drops[drops.length - 1]
    if (last !== undefined && t - last < MIN_GAP_BARS * bar - 1e-6) continue
    if (!passes(t)) continue
    // The first beat that passes may be early: the drop is the biggest step up close after it.
    let best = t
    for (let j = k + 1; ; j++) {
      const u = grid.firstBeatSec + j * beat
      if (u - t > BEFORE_BARS * bar + 1e-6) break
      if (passes(u) && step(u) > step(best)) best = u
    }
    drops.push(best)
  }
  return drops
}
