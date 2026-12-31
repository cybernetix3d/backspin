// Finds a track's tempo and where its beats fall. Assumes one steady tempo,
// which holds for nearly all electronic music.

export interface BeatGrid {
  bpm: number
  /** Time of the first beat at or after the start of the track, in seconds. */
  firstBeatSec: number
  /**
   * A time where a bar of 4 beats, and a phrase of 16, starts. Bars run either way from here.
   * Missing on older grids: then they start at `firstBeatSec`.
   */
  firstBarSec?: number
}

export const BEATS_PER_BAR = 4
export const BEATS_PER_PHRASE = 16

/** Where a bar and phrase start, in seconds. */
export const barStart = (grid: BeatGrid): number => grid.firstBarSec ?? grid.firstBeatSec

/**
 * The whole grid moved by some beats, bar markers and all: one beat when the bars start on the
 * wrong beat, half a beat when the beats were found between the kicks.
 */
export function shiftGrid(grid: BeatGrid, beats: number): BeatGrid {
  const beat = 60 / grid.bpm
  const bar = barStart(grid) + beats * beat
  const first = bar % beat
  return { bpm: grid.bpm, firstBeatSec: first < 0 ? first + beat : first, firstBarSec: bar }
}

/** How many beats at `own` BPM go into one at `bpm`: 1, or 2 or a half when that is closer. */
export function beatRatio(own: number, bpm: number): number {
  const distance = (k: number): number => Math.abs(Math.log((bpm * k) / own))
  return [1, 2, 0.5].reduce((best, k) => (distance(k) < distance(best) - 1e-9 ? k : best))
}

const HOP = 256
const MIN_BPM = 70
const MAX_BPM = 180
const FOLD_BINS = 96
const MAX_GUESSES = 4
const CLEAR = 2
/** How long a kick's low end is followed, in bins: a sixth of a beat, about 80 ms. */
const KICK_BINS = 16
const VOTE_BEATS = 24

export interface Onsets {
  /** How sharply the low end, and everything together, get louder at each hop. */
  low: Float32Array
  all: Float32Array
  /** How much louder the top end gets at each hop, loud hits counting most. */
  click: Float32Array
  /** Plain energy per hop below about 150 Hz. */
  eLow: Float32Array
}

export function onsets(channels: Float32Array[], sampleRate: number): Onsets {
  const l = channels[0]
  const r = channels.length > 1 ? channels[1] : l
  const frames = Math.floor(l.length / HOP)
  const k = 1 - Math.exp((-2 * Math.PI * 150) / sampleRate)
  const eLow = new Float32Array(frames)
  const eHigh = new Float32Array(frames)
  let a = 0
  let b = 0
  let sumLow = 0
  let sumHigh = 0
  for (let f = 0; f < frames; f++) {
    let lo = 0
    let hi = 0
    for (let i = f * HOP; i < (f + 1) * HOP; i++) {
      const x = (l[i] + r[i]) * 0.5
      a += (x - a) * k
      b += (a - b) * k
      lo += b * b
      hi += (x - a) * (x - a)
    }
    eLow[f] = lo
    eHigh[f] = hi
    sumLow += lo
    sumHigh += hi
  }
  const low = new Float32Array(frames)
  const all = new Float32Array(frames)
  const scaleLow = sumLow > 0 ? (20 * frames) / sumLow : 0
  const scaleHigh = sumHigh > 0 ? (20 * frames) / sumHigh : 0
  for (let f = 1; f < frames; f++) {
    const rise = (e: Float32Array, scale: number): number =>
      Math.max(0, Math.log1p(e[f] * scale) - Math.log1p(e[f - 1] * scale))
    low[f] = rise(eLow, scaleLow)
    all[f] = low[f] + 0.6 * rise(eHigh, scaleHigh)
  }
  const click = eHigh.map((e, f) => (f === 0 ? 0 : Math.max(0, e - eHigh[f - 1])))
  return { low, all, click, eLow }
}

/** Strength of a steady pulse at `perFrame` cycles a frame, with its 2nd and 4th harmonics. */
function pulse(env: Float32Array, perFrame: number): number {
  let total = 0
  for (const h of [1, 2, 4]) {
    const w = 2 * Math.PI * perFrame * h
    const cw = Math.cos(w)
    const sw = Math.sin(w)
    let c = 1
    let s = 0
    let re = 0
    let im = 0
    for (let i = 0; i < env.length; i++) {
      re += env[i] * c
      im += env[i] * s
      const next = c * cw - s * sw
      s = s * cw + c * sw
      c = next
    }
    total += re * re + im * im
  }
  return total
}

interface Stack {
  peak: number
  average: number
  at: (bin: number) => number
  smooth: (bin: number) => number
}

/** Lays every beat of `period` hops on top of each other. The low end counts most: that is the kick. */
function stack(low: Float32Array, all: Float32Array, period: number): Stack {
  const bins = new Float64Array(FOLD_BINS)
  for (let i = 0; i < all.length; i++) {
    const where = ((i % period) / period) * FOLD_BINS
    const bin = Math.floor(where) % FOLD_BINS
    const part = where - Math.floor(where)
    const v = low[i] + 0.25 * all[i]
    bins[bin] += v * (1 - part)
    bins[(bin + 1) % FOLD_BINS] += v * part
  }
  const at = (i: number): number => bins[(i + FOLD_BINS) % FOLD_BINS]
  const smooth = (i: number): number =>
    at(i - 2) + 2 * at(i - 1) + 3 * at(i) + 2 * at(i + 1) + at(i + 2)
  let peak = 0
  let total = 0
  for (let i = 0; i < FOLD_BINS; i++) {
    total += smooth(i)
    if (smooth(i) > smooth(peak)) peak = i
  }
  return { peak, average: total / FOLD_BINS, at, smooth }
}

/** Returns null when there is no clear steady beat. */
export function findBeatGrid(channels: Float32Array[], sampleRate: number): BeatGrid | null {
  if (channels.length === 0 || channels[0].length < sampleRate * 4) return null
  const heard = onsets(channels, sampleRate)
  const fps = sampleRate / HOP
  const grid = gridFromOnsets(heard, fps)
  // A sustained chord or offbeat hat can bury a soft kick in the broadband clicks.
  // Retry with bass attacks only for a missing grid or a very short, ambiguous edit.
  if (!grid || heard.all.length < 8 * fps) {
    const bass = bassGrid(heard, fps)
    if (bass) return { ...bass.grid, firstBarSec: findBars(bass.heard, fps, bass.grid) }
  }
  return grid === null ? null : { ...grid, firstBarSec: findBars(heard, fps, grid) }
}

function bassGrid(heard: Onsets, fps: number): { grid: BeatGrid; heard: Onsets } | null {
  const attack = heard.eLow.map((level, i, energy) => (i ? Math.max(0, level - energy[i - 1]) : 0))
  const bass = { ...heard, all: attack, click: attack }
  const grid = gridFromOnsets(bass, fps)
  if (!grid) return null
  // Demand concentrated, recurring attacks. A single loud transition or a diffuse
  // bass line should not create a grid that could take control of Sync.
  const period = (60 * fps) / grid.bpm
  let total = 0
  let onBeat = 0
  let hits = 0
  let last = -1
  const mean = attack.reduce((sum, x) => sum + x, 0) / attack.length
  for (let i = 0; i < attack.length; i++) {
    total += attack[i]
    const phase = (i - grid.firstBeatSec * fps) / period
    const beat = Math.round(phase)
    if (Math.abs(phase - beat) > 0.06) continue
    onBeat += attack[i]
    if (beat !== last && attack[i] > mean * 3) {
      hits++
      last = beat
    }
  }
  return onBeat > 0.35 * total && hits >= Math.max(6, (0.55 * attack.length) / period)
    ? { grid, heard: bass }
    : null
}

/** How much one choice must stand out from the next before it beats the first-kick guess. */
const BAR_CLEAR = 0.06
const PHRASE_CLEAR = 0.12

/**
 * Where bars and 16-beat phrases start, in seconds. Club music puts what is new on beat 1: crashes,
 * fills ending, sounds coming in. So bars start on the beat of the four with the most going on, and
 * phrases where the sound changes most from one bar to the next. When neither stands out, counting
 * starts at the first kick, as most tracks open on a downbeat.
 */
export function findBars(heard: Onsets, fps: number, grid: BeatGrid): number {
  const { low, all, click, eLow } = heard
  const n = all.length
  const beat = 60 / grid.bpm
  const beats = Math.floor((n / fps - grid.firstBeatSec) / beat)
  if (beats < BEATS_PER_PHRASE * 2) return grid.firstBeatSec
  const frame = (b: number): number => Math.round((grid.firstBeatSec + b * beat) * fps)
  const peak = (env: Float32Array, b: number): number => {
    let top = 0
    for (let i = frame(b) - 2; i <= frame(b) + 2; i++)
      if (i >= 0 && i < n) top = Math.max(top, env[i])
    return top
  }
  const mean = (env: Float32Array, from: number, to: number): number => {
    let sum = 0
    const a = Math.max(0, from)
    const z = Math.min(n, to)
    for (let i = a; i < z; i++) sum += env[i]
    return z > a ? sum / (z - a) : 0
  }

  const kicks = Array.from({ length: beats }, (_, b) => peak(low, b))
  const typical = [...kicks].sort((x, y) => x - y)[Math.floor(beats / 2)]
  const firstKick = Math.max(
    0,
    kicks.findIndex((k) => k > 0.5 * typical)
  )

  // Bars: which beat of the four has the most hits and the brightest ones.
  const allAvg = mean(all, 0, n) || 1
  const clickAvg = mean(click, 0, n) || 1
  const accent = Array.from(
    { length: beats },
    (_, b) => peak(all, b) / allAvg + peak(click, b) / clickAvg
  )
  const bar = pick(
    Array.from({ length: BEATS_PER_BAR }, (_, p) => p),
    (p) => average(accent, firstKick, p, BEATS_PER_BAR),
    BAR_CLEAR,
    firstKick % BEATS_PER_BAR
  )

  // Phrases: which of the four bars in sixteen beats changes the sound most from the bar before.
  const lowAvg = mean(eLow, 0, n) || 1
  const change = Array.from({ length: beats }, (_, b) => {
    const before = [frame(b - BEATS_PER_BAR), frame(b)] as const
    const after = [frame(b), frame(b + BEATS_PER_BAR)] as const
    if (b < BEATS_PER_BAR || b + BEATS_PER_BAR >= beats) return 0
    return (
      Math.abs(mean(eLow, ...after) - mean(eLow, ...before)) / lowAvg +
      Math.abs(mean(all, ...after) - mean(all, ...before)) / allAvg
    )
  })
  const kickPhrase = firstKick % BEATS_PER_PHRASE
  const phrase = pick(
    Array.from({ length: BEATS_PER_PHRASE / BEATS_PER_BAR }, (_, k) => bar + k * BEATS_PER_BAR),
    (q) => average(change, firstKick, q, BEATS_PER_PHRASE),
    PHRASE_CLEAR,
    kickPhrase % BEATS_PER_BAR === bar ? kickPhrase : bar
  )
  return grid.firstBeatSec + phrase * beat
}

/** The mean of `values` at `phase`, `phase + every`, ... from `from` on. */
function average(values: number[], from: number, phase: number, every: number): number {
  let sum = 0
  let count = 0
  const start = phase + Math.ceil((from - phase) / every) * every
  for (let b = start; b < values.length; b += every) {
    sum += values[b]
    count++
  }
  return count === 0 ? 0 : sum / count
}

/** The option that scores clearly best, or `fallback` when none stands out. */
function pick(
  options: number[],
  score: (o: number) => number,
  clear: number,
  fallback: number
): number {
  const scored = options.map((o) => ({ o, s: score(o) })).sort((x, y) => y.s - x.s)
  const [best, next] = scored
  const level = scored.reduce((sum, x) => sum + x.s, 0) / scored.length || 1
  return (best.s - next.s) / level > clear ? best.o : fallback
}

/** `fps` is hops per second. */
export function gridFromOnsets(heard: Onsets, fps: number): BeatGrid | null {
  const { all } = heard
  const n = all.length

  // Rough tempo: how well the track lines up with itself one to four beats later.
  const maxLag = Math.min(n - 1, Math.ceil((fps * 60 * 4) / MIN_BPM) + 2)
  const mean = all.reduce((sum, v) => sum + v, 0) / n
  if (mean <= 0) return null
  const self = new Float64Array(maxLag + 1)
  for (let lag = 1; lag <= maxLag; lag++) {
    let sum = 0
    for (let i = lag; i < n; i++) sum += (all[i] - mean) * (all[i - lag] - mean)
    self[lag] = sum / (n - lag)
  }
  const near = (lag: number): number => {
    const i = Math.round(lag)
    return i + 1 > maxLag ? 0 : Math.max(self[i - 1], self[i], self[i + 1])
  }
  const guesses: { bpm: number; score: number }[] = []
  for (let bpm = MIN_BPM; bpm <= MAX_BPM; bpm += 0.25) {
    const lag = (fps * 60) / bpm
    const octaves = Math.log2(bpm / 125)
    const score = (near(lag) + near(lag * 2) + near(lag * 4)) * Math.exp(-0.9 * octaves * octaves)
    if (score > 0) guesses.push({ bpm, score })
  }
  guesses.sort((x, y) => y.score - x.score)

  // Rhythms also line up at two thirds or three quarters of the tempo, so try the
  // likeliest few and keep the one whose hits land most squarely on top of each other.
  const tried: number[] = []
  let chosen: Fit | null = null
  const attempt = (bpm: number): void => {
    if (tried.some((t) => Math.abs(t / bpm - 1) < 0.03)) return
    tried.push(bpm)
    const found = fit(heard, fps, bpm)
    if (chosen === null || likely(found) > likely(chosen)) chosen = found
  }
  for (const { bpm } of guesses) {
    if (tried.length === MAX_GUESSES) break
    attempt(bpm)
  }
  // A winner outside the usual range may be a rhythm over the real beat: always hear that out.
  const first = chosen as Fit | null
  if (first === null) return null
  for (const ratio of [3 / 2, 4 / 3, 3 / 4, 2 / 3]) {
    const bpm = first.grid.bpm * ratio
    const usual = (t: number): boolean => t >= 112 && t <= 145
    if (!usual(first.grid.bpm) && usual(bpm)) attempt(bpm)
  }
  const last = chosen as Fit | null
  return last === null || last.clarity < CLEAR ? null : last.grid
}

/** How clear the beat is, leaning towards the tempos most club music has when two are about as clear. */
function likely({ grid, clarity }: Fit): number {
  const octaves = Math.log2(grid.bpm / 125)
  return clarity * Math.exp(-0.9 * octaves * octaves)
}

interface Fit {
  grid: BeatGrid
  /** How far the strongest spot in the beat stands above the average. 1 = no beat at all. */
  clarity: number
}

/** The exact tempo and beat position near `rough`. */
function fit(heard: Onsets, fps: number, rough: number): Fit {
  const { low, all } = heard
  const n = all.length
  // Exact tempo: the steady pulse that fits the whole track best, judged both by
  // everything that gets louder and by the clicks alone. A busy bassline can pull
  // the first one off, so the nearest whole number gets a hearing too.
  const step = (60 * 0.1) / (n / fps)
  const options = [Math.round(rough)]
  for (const env of [all, heard.click]) {
    const exact = bestPulse(env, fps, rough, step)
    options.push(exact, Math.round(exact))
  }
  let best: Fit | null = null
  for (const option of options) {
    let bpm = option
    if (Math.abs(bpm / rough - 1) > 0.03) continue
    const fold = stack(low, all, (fps * 60) / bpm)
    // An equally strong hit halfway between beats: the real tempo is twice as fast.
    if (bpm * 2 <= MAX_BPM && fold.smooth(fold.peak + FOLD_BINS / 2) > 0.7 * fold.smooth(fold.peak))
      bpm *= 2
    const kick = findKick(heard, (fps * 60) / bpm)
    // Most tracks are made at a whole number, so that wins a near tie.
    const clarity = kick.clarity * (Number.isInteger(option) ? 1.02 : 1)
    if (best === null || clarity > best.clarity) {
      best = {
        grid: { bpm: Math.round(bpm * 1000) / 1000, firstBeatSec: (kick.at * 60) / bpm },
        clarity
      }
    }
  }
  return best ?? { grid: { bpm: rough, firstBeatSec: 0 }, clarity: 0 }
}

function bestPulse(env: Float32Array, fps: number, rough: number, step: number): number {
  let bpm = rough
  let top = 0
  for (let c = rough * 0.98; c <= rough * 1.02; c += step) {
    const p = pulse(env, c / 60 / fps)
    if (p > top) {
      top = p
      bpm = c
    }
  }
  const before = pulse(env, (bpm - step) / 60 / fps)
  const after = pulse(env, (bpm + step) / 60 / fps)
  const bend = before - 2 * top + after
  return bend < 0 ? bpm + (step * 0.5 * (before - after)) / bend : bpm
}

const wrap = (i: number): number => (i + FOLD_BINS) % FOLD_BINS

/**
 * Where in the beat the kick lands, 0 to 1: a sharp click with low end that
 * lasts after it. A bass note swelling up before the kick has no click, and an
 * offbeat hat has no low end. Each stretch of the track gets an equal vote, so
 * a loud breakdown cannot outweigh the rest.
 */
function findKick({ eLow, click }: Onsets, period: number): { at: number; clarity: number } {
  const n = eLow.length
  const stretches = Math.max(1, Math.round(n / (period * VOTE_BEATS)))
  const votes = new Float64Array(FOLD_BINS)
  const sharpness = new Float64Array(FOLD_BINS)
  const clicks = new Float64Array(FOLD_BINS)
  for (let v = 0; v < stretches; v++) {
    const from = Math.floor((v * n) / stretches)
    const to = Math.floor(((v + 1) * n) / stretches)
    const low = foldRange(eLow, from, to, period, Math.sqrt)
    const hits = foldRange(click, from, to, period)
    const body: number[] = []
    const sharp: number[] = []
    for (let i = 0; i < FOLD_BINS; i++) {
      let rise = 0
      for (let d = 1; d <= KICK_BINS; d++) rise += low[wrap(i + d)] - low[wrap(i - d)]
      body.push(Math.max(0, rise))
      sharp.push(hits[wrap(i - 1)] + 2 * hits[i] + hits[wrap(i + 1)])
    }
    const mostBody = Math.max(...body)
    const mostSharp = Math.max(...sharp)
    if (mostBody <= 0 || mostSharp <= 0) continue
    for (let i = 0; i < FOLD_BINS; i++) {
      votes[i] += (sharp[i] / mostSharp) * (0.3 + (0.7 * body[i]) / mostBody)
      sharpness[i] += sharp[i] / mostSharp
      clicks[i] += hits[i] / mostSharp
    }
  }
  const peak = votes.indexOf(Math.max(...votes))
  let weight = 0
  let centre = 0
  for (let d = -2; d <= 2; d++) {
    weight += clicks[wrap(peak + d)]
    centre += clicks[wrap(peak + d)] * d
  }
  const average = sharpness.reduce((sum, v) => sum + v, 0) / FOLD_BINS
  return {
    at: wrap(peak + (weight > 0 ? centre / weight : 0)) / FOLD_BINS,
    clarity: average > 0 ? sharpness[peak] / average : 0
  }
}

/** Lays the beats between two hops on top of each other. */
function foldRange(
  env: Float32Array,
  from: number,
  to: number,
  period: number,
  shape = (v: number): number => v
): Float64Array {
  const bins = new Float64Array(FOLD_BINS)
  for (let i = from; i < to; i++) {
    const where = ((i % period) / period) * FOLD_BINS
    const bin = Math.floor(where) % FOLD_BINS
    const part = where - Math.floor(where)
    const v = shape(env[i])
    bins[bin] += v * (1 - part)
    bins[(bin + 1) % FOLD_BINS] += v * part
  }
  return bins
}
