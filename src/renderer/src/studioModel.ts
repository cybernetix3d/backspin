import { computeBands, shrinkBands, type Bands } from '../../audio/bands'
import type { BeatGrid } from '../../audio/beatgrid'
import { BUILD_PADS, type BuildRecipe, type LaneName } from '../../shared/build'
import { SAMPLE_SECONDS, type SampleClip } from './sampler'

export const BARS = [1, 2, 4, 8, 16, 32]
export const LANES = {
  highpass: 'High pass',
  echo: 'Echo',
  echoBeats: 'Echo time',
  reverb: 'Reverb',
  noise: 'Noise',
  noisePitch: 'Noise pitch',
  roll: 'Roll'
}
export const STEPS: Partial<Record<LaneName, number[]>> = {
  echoBeats: [1 / 8, 1 / 4, 1 / 2, 1],
  roll: [0, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1]
}

export const programKey = (pad: number): string => 'pad-fx2-' + pad

export function readProgram(saved: string | null, pad: number): BuildRecipe {
  const factory = BUILD_PADS[pad]
  if (!saved) return factory
  try {
    const program = JSON.parse(saved) as BuildRecipe
    if (
      !BARS.includes(program.bars) ||
      !BUILD_PADS.some((p) => p.kind === program.kind) ||
      (program.name !== undefined &&
        (typeof program.name !== 'string' || program.name.length > 10)) ||
      !program.lanes ||
      Array.isArray(program.lanes) ||
      typeof program.lanes !== 'object'
    )
      return factory
    for (const [key, points] of Object.entries(program.lanes)) {
      if (
        !Object.hasOwn(LANES, key) ||
        !Array.isArray(points) ||
        !points.length ||
        points.length > 9
      )
        return factory
      const values = STEPS[key as LaneName]
      let prev = -1
      for (const point of points) {
        if (!Array.isArray(point) || point.length !== 2) return factory
        const [at, value] = point
        if (
          !Number.isFinite(at) ||
          at < 0 ||
          at > 1 ||
          at <= prev ||
          !Number.isFinite(value) ||
          value < 0 ||
          value > 1 ||
          (values && !values.includes(value))
        )
          return factory
        prev = at
      }
    }
    return program
  } catch {
    return factory
  }
}

export type StudioSource = SampleClip & { grid: BeatGrid | null; zoom: Bands; overview: Bands }
export type Region = { start: number; end: number }
export const initialTrim = { fadeIn: 4, fadeOut: 8, gain: 0, reverse: false }
export const clamp = (v: number, min: number, max: number): number =>
  Math.max(min, Math.min(v, max))
export const seconds = (clip: SampleClip): number => clip.channels[0].length / clip.sampleRate

export function regionAt(duration: number, at: number, length: number): Region {
  const size = clamp(length, Math.min(0.01, duration), Math.min(duration, SAMPLE_SECONDS))
  const start = clamp(at, 0, duration - size)
  return { start, end: start + size }
}

export function cutClip(
  source: SampleClip,
  region: Region,
  trim: typeof initialTrim,
  name: string
): SampleClip {
  const rate = source.sampleRate
  const first = Math.max(0, Math.round(region.start * rate))
  const last = Math.min(
    source.channels[0].length,
    first + SAMPLE_SECONDS * rate,
    Math.round(region.end * rate)
  )
  if (!(last > first)) throw new Error('Select some audio first.')
  const gain = 10 ** (trim.gain / 20)
  const fadeIn = (trim.fadeIn * rate) / 1000
  const fadeOut = (trim.fadeOut * rate) / 1000
  const channels = source.channels.map((channel) => {
    const part = channel.slice(first, last)
    if (trim.reverse) part.reverse()
    for (let i = 0; i < part.length; i++) {
      const envelope = Math.min(
        1,
        fadeIn ? i / fadeIn : 1,
        fadeOut ? (part.length - 1 - i) / fadeOut : 1
      )
      part[i] = clamp(part[i] * gain * envelope, -1, 1)
    }
    return part
  })
  return { name: name.trim() || source.name, channels, sampleRate: rate }
}

export function fromClip(clip: SampleClip, grid: BeatGrid | null = null): StudioSource {
  const zoom = computeBands(clip.channels, clip.sampleRate, 128)
  return { ...clip, grid, zoom, overview: shrinkBands(zoom, 1500) }
}

/** A single bar of kick, offbeat hats, backbeat claps and bass for auditioning with empty decks. */
export function testBeat(bpm: number): SampleClip {
  const sampleRate = 48000
  const loop = new Float32Array(Math.round((sampleRate * 240) / bpm))
  let seed = 12345
  for (let i = 0; i < loop.length; i++) {
    const beat = (i * 4) / loop.length
    const t = ((beat % 1) * 60) / bpm
    const hat = ((beat % 0.5) * 60) / bpm
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    const noise = seed / 2147483648 - 1
    const kick =
      0.65 * Math.exp(-13 * t) * Math.sin(2 * Math.PI * (52 * t + 2.4 * (1 - Math.exp(-65 * t))))
    const clap = Math.floor(beat) % 2 ? 0.32 * noise * Math.exp(-25 * t) : 0
    const bass =
      t > 0.12 ? 0.23 * Math.sin(2 * Math.PI * 98 * (t - 0.12)) * Math.exp(-8 * (t - 0.12)) : 0
    loop[i] =
      0.8 * (kick + clap + bass + noise * (beat % 1 >= 0.5 ? 0.21 : 0.08) * Math.exp(-90 * hat))
  }
  return { name: 'Test beat', channels: [loop], sampleRate }
}
