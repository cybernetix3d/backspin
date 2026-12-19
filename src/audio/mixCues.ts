import type { HotCue } from '../shared/types'
import type { Bands } from './bands'
import { barStart, BEATS_PER_BAR, BEATS_PER_PHRASE, type BeatGrid } from './beatgrid'

const NAMES = ['Mix in', 'Fully in', 'Mix out', 'Fully out']

/** Four suggested handoff points. Analysis never writes to the DJ's pads. */
export function mixCues(
  zoom: Bands,
  sampleRate: number,
  durationSec: number,
  grid: BeatGrid | null
): HotCue[] {
  const dt = zoom.samplesPerBucket / sampleRate
  const count = Math.min(zoom.low.length, zoom.mid.length, zoom.high.length)
  const length = Math.min(durationSec, count * dt)
  if (!(dt > 0 && Number.isFinite(dt) && length > 0 && count >= 4)) return []

  // Include percussion and vocals in the audible range, but give bass more weight when
  // deciding where a sparse intro or outro gives way to the body of the track.
  const sums = new Float64Array(count + 1)
  let peak = 0
  for (let i = 0; i < count; i++) {
    const level = zoom.low[i] + 0.7 * zoom.mid[i] + 0.4 * zoom.high[i]
    sums[i + 1] = sums[i] + level
    peak = Math.max(peak, level)
  }
  if (!(peak > 0)) return []
  const mean = (from: number, to: number): number => {
    const a = Math.max(0, Math.round(from / dt))
    const b = Math.min(count, Math.round(to / dt))
    return b > a ? (sums[b] - sums[a]) / (b - a) : 0
  }
  // Skip silence and near-silent reverb tails. Leave the final cue inside playable audio.
  let first = 0
  let last = count - 1
  while (first < last && sums[first + 1] - sums[first] < peak * 0.035) first++
  while (last > first && sums[last + 1] - sums[last] < peak * 0.035) last--
  const from = first * dt
  const to = Math.min(last * dt, length - 1 / sampleRate)
  if (last - first < 3 || !(to > from)) return []

  // Use downbeats on a normal track, single beats on a short edit. Without a reliable
  // grid, test the energy transitions directly and make no assumptions about the BPM.
  const beat = grid !== null && grid.bpm >= 20 && grid.bpm <= 400 ? 60 / grid.bpm : 0
  const bar = beat * BEATS_PER_BAR
  const phrase = beat * BEATS_PER_PHRASE
  const origin = grid === null || !Number.isFinite(barStart(grid)) ? 0 : barStart(grid)
  const span = to - from
  const step = bar > 0 && span >= 6 * bar ? bar : beat > 0 && span >= 6 * beat ? beat : 0
  // A transient can be a few milliseconds after the grid line it belongs to.
  const start = step
    ? origin + Math.ceil((Math.max(0, from - 0.04) - origin) / step - 1e-9) * step
    : from
  // Give the last pad enough audio to audition, even when there's no grid.
  const latest = Math.min(to, length - Math.min(0.5, span / 12))
  const end = step ? origin + Math.floor((latest - origin) / step + 1e-9) * step : latest
  const width = end - start
  if (!(width > 0)) return []
  const target = Math.min(width * 0.22, bar ? 16 * bar : 30)
  const window = Math.min(width * 0.08, phrase || 6)

  // Score the first and last thirds in opposite directions. Look for a sustained rise
  // going into the music, preferring phrase lines and a 16-bar blend on even material.
  const transition = (edge: number, direction: 1 | -1): number => {
    let best = edge + direction * target
    let score = -Infinity
    const stride = step || Math.min(0.25, width / 60)
    for (let n = 1; n * stride <= width / 3 + 1e-9; n++) {
      const distance = n * stride
      const t = edge + direction * distance
      const w = Math.min(distance, window)
      const before = mean(t - w, t)
      const after = mean(t, t + w)
      const change = (direction * (after - before)) / (before + after + 0.01 * peak)
      const phraseAt = phrase ? (t - origin) / phrase : 0
      const onPhrase = step > 0 && Math.abs(phraseAt - Math.round(phraseAt)) < 1e-6
      const value = change + (onPhrase ? 0.1 : 0) - 0.25 * Math.abs(distance / target - 1)
      if (value > score) {
        best = t
        score = value
      }
    }
    return best
  }
  const times = [Math.max(0, start), transition(start, 1), transition(end, -1), end]
  return times.map((sec, i) => ({ sec, name: NAMES[i], color: null }))
}

/** Preserve manually set and imported cues, including their colours and names. */
export function mergeMixCues(existing: (HotCue | null)[], proposed: HotCue[]): (HotCue | null)[] {
  if (proposed.length !== NAMES.length) return existing
  const result = existing.slice()
  proposed.forEach((cue, i) => {
    result[i] ??= cue
  })
  return result
}
