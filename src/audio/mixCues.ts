import type { HotCue } from '../shared/types'
import type { Bands } from './bands'
import { barStart, BEATS_PER_BAR, BEATS_PER_PHRASE, type BeatGrid } from './beatgrid'

const NAMES = ['Mix in', 'Fully in', 'Mix out', 'Fully out']

/** Look for a repeating attack in any band, including hats or a snare over a pad.
 * A quiet opening doesn't need to compete with the loudest kick later in the track. */
function firstHit(
  bands: Float32Array[],
  thresholds: number[],
  first: number,
  last: number,
  dt: number,
  beat: number
): number {
  if (!beat) return first
  const period = beat / dt
  const tolerance = Math.max(1, Math.round(0.035 / dt))
  const lookback = Math.max(1, Math.round(0.025 / dt))
  // Don't skip a sparse introduction to chase the main groove.
  const limit = Math.min(last, first + 8 * BEATS_PER_BAR * period)
  const attack = (i: number): boolean =>
    bands.some((band, b) => {
      const before = band[i - lookback] ?? 0
      return band[i] - before >= thresholds[b] && band[i] > before * 1.5
    })
  for (let i = first; i <= limit; i++) {
    if (!attack(i)) continue
    let hits = 0
    // Pickups, offbeats and half-time patterns can establish the pulse too.
    for (let n = 1; n <= 8; n++) {
      const next = Math.round(i + (n * period) / 2)
      for (let j = next - tolerance; j <= Math.min(last, next + tolerance); j++) {
        if (j > i && attack(j)) {
          if (++hits === 2) return i
          break
        }
      }
    }
  }
  return first
}

/** Prefer complete phrases within the last minute to minute and a half of music.
 * At 128 BPM either length fits, so give extended tracks the longer transition. */
function mixOut(
  to: number,
  origin: number,
  bar: number,
  introEnd: number,
  extended: boolean
): number {
  const phraseLength = bar * (BEATS_PER_PHRASE / BEATS_PER_BAR)
  const phrase = phraseLength <= 30 ? phraseLength : bar
  const earliest = Math.ceil((Math.max(to - 90, introEnd + bar) - origin) / phrase - 1e-9)
  const latest = Math.floor((to - 60 - origin) / phrase + 1e-9)
  const bars = 32 * bar < 60 || (extended && 48 * bar <= 90) ? 48 : 32
  const preferred = Math.round((to - bars * bar - origin) / phrase)
  return origin + Math.min(latest, Math.max(preferred, earliest)) * phrase
}

/** Four suggested handoff points. Analysis never writes to the DJ's pads. */
export function mixCues(
  zoom: Bands,
  sampleRate: number,
  durationSec: number,
  grid: BeatGrid | null
): HotCue[] {
  const dt = zoom.samplesPerBucket / sampleRate
  const bands = [zoom.low, zoom.mid, zoom.high]
  const count = Math.min(...bands.map((band) => band.length), Math.ceil(durationSec / dt))
  const length = Math.min(durationSec, count * dt)
  if (!(dt > 0 && Number.isFinite(dt) && length > 0 && count >= 4)) return []

  const peaks = bands.map((band) => {
    let peak = 0
    for (let i = 0; i < count; i++) peak = Math.max(peak, band[i])
    return peak
  })
  const peak = Math.max(...peaks)
  if (!(peak > 0)) return []
  const thresholds = peaks.map((p) => Math.max(peak * 0.005, p * 0.025))
  const audible = (i: number): boolean => bands.some((band, b) => band[i] >= thresholds[b])
  let first = 0
  let last = count - 1
  while (first < last && !audible(first)) first++
  while (last > first && !audible(last)) last--
  if (last - first < 3) return []

  const beat = grid && grid.bpm >= 20 && grid.bpm <= 400 ? 60 / grid.bpm : 0
  const origin = grid && Number.isFinite(barStart(grid)) ? barStart(grid) : 0
  const bar = BEATS_PER_BAR * beat
  const extended = durationSec > 360
  const hit = firstHit(bands, thresholds, first, last, dt, beat) * dt
  // Snap only within the attack's own bucket or a few milliseconds before it.
  // The first hit can be on beat two or an upbeat. Never wait for the next bar.
  const nearest = beat ? origin + Math.round((hit - origin) / beat) * beat : hit
  const start = nearest >= hit - 0.03 && nearest <= hit + dt ? Math.max(0, nearest) : hit
  const to = Math.min(length, (last + 1) * dt)
  const latest = Math.min(last * dt, length - Math.min(0.5, (to - start) / 12))
  if (!beat || latest - start < 4 * bar) {
    // Short unmetered edits still benefit from the energy changes in the recording.
    if (to - start <= 150) return energyCues(zoom, sampleRate, durationSec, null)
    const times = [start, start + 60, to - (extended ? 90 : 60), latest]
    return times.map((sec, i) => ({ sec, name: NAMES[i], color: null }))
  }
  const end = origin + Math.floor((latest - origin) / bar + 1e-9) * bar
  let bars = extended ? 64 : 32
  let out = mixOut(to, origin, bar, start + bars * bar, extended)
  // Keep at least one bar between cues. Try the normal intro before
  // shortening both transitions for an edit that cannot fit them.
  if (start + (bars + 1) * bar > out) bars = 32
  if (start + (bars + 1) * bar > out) {
    while (bars > 1 && (2 * bars + 1) * bar > end - start) bars /= 2
    out = end - bars * bar
  }
  const times = [start, start + bars * bar, out, end]
  return times.map((sec, i) => ({ sec, name: NAMES[i], color: null }))
}

/** Where a track is mixed in and out, in seconds. */
export interface MixPoints {
  in: number
  fullyIn: number
  out: number
  fullyOut: number
}

/** The suggested points, with the track's own cues of the same names in their place if they make sense. */
export function mixPoints(
  proposed: HotCue[],
  own: readonly (HotCue | null)[],
  durationSec: number
): MixPoints {
  const pick = (sec: (name: string, i: number) => number): MixPoints => {
    const [a, b, c, d] = NAMES.map(sec)
    return { in: a, fullyIn: b, out: c, fullyOut: d }
  }
  const suggested = pick((_, i) => proposed[i]?.sec ?? (durationSec * i) / 3)
  const chosen = pick(
    (name, i) => own.find((cue) => cue?.name === name)?.sec ?? Object.values(suggested)[i]
  )
  const { in: from, fullyIn, out, fullyOut } = chosen
  return from < fullyIn && from < out && out < fullyOut && fullyOut <= durationSec
    ? chosen
    : suggested
}

/** Original energy-based suggestions, also used to recognise unedited older sets. */
function energyCues(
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

/** Older saves have no source flag. Labels alone are never enough to move a pad. */
export function hasMixLabels(cues: (HotCue | null)[] | null): boolean {
  return NAMES.every((name, i) => cues?.[i]?.name === name && cues[i]?.color === null)
}

/** Only an explicitly requested update can replace a complete, unchanged older set.
 * The caller excludes imported pads. A renamed, moved or recoloured cue protects the whole set. */
export function matchesOldMixCues(
  cues: (HotCue | null)[],
  zoom: Bands,
  sampleRate: number,
  durationSec: number,
  grid: BeatGrid | null
): boolean {
  if (!hasMixLabels(cues)) return false
  const old = energyCues(zoom, sampleRate, durationSec, grid)
  return old.length === NAMES.length && old.every((cue, i) => cue.sec === cues[i]?.sec)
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
