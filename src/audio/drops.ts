// Guesses where a track's drops are: a phrase start where the bass comes back in
// after a quiet stretch, and stays.

import { barStart, BEATS_PER_BAR, BEATS_PER_PHRASE, type BeatGrid } from './beatgrid'

/** The typical loud level of a track: this share of its bars are quieter. */
export const LOUD_PERCENTILE = 0.6
/** The bars before a drop count as quiet when their bass is under this share of the loud level. */
export const QUIET_RATIO = 1 / 3
/** How many bars of bass must follow a drop. */
export const AFTER_BARS = 8
/** How many bars of quiet must come before a drop. */
export const BEFORE_BARS = 4
/** Drops closer together than this are one drop. */
export const MIN_GAP_BARS = 32
/** The bass after a drop must reach this share of the loud level. */
const BACK_RATIO = 0.8

/**
 * Where the bass comes back in, in seconds, earliest first. Each is a phrase start with a quiet
 * stretch of BEFORE_BARS before it and a loud stretch of AFTER_BARS after it, both inside the track.
 * `low` is the bass level of the track in buckets of `secPerBucket` seconds.
 */
export function findDrops(low: Float32Array, secPerBucket: number, grid: BeatGrid, durationSec: number): number[] {
  const beat = 60 / grid.bpm
  const bar = beat * BEATS_PER_BAR
  const phrase = beat * BEATS_PER_PHRASE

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

  const drops: number[] = []
  const first = Math.ceil((BEFORE_BARS * bar - origin) / phrase - 1e-9)
  for (let k = first; ; k++) {
    const t = origin + k * phrase
    if (t + AFTER_BARS * bar > durationSec + 1e-6) break
    if (average(t - BEFORE_BARS * bar, t) >= loud * QUIET_RATIO) continue
    if (average(t, t + AFTER_BARS * bar) < loud * BACK_RATIO) continue
    const last = drops[drops.length - 1]
    if (last !== undefined && t - last < MIN_GAP_BARS * bar - 1e-6) continue
    drops.push(t)
  }
  return drops
}
