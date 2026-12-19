import { expect, test } from 'vitest'
import { computeBands, type Bands } from '../../src/audio/bands'
import { matchesOldMixCues, mergeMixCues, mixCues } from '../../src/audio/mixCues'
import type { HotCue } from '../../src/shared/types'

const rate = 100
const grid = { bpm: 120, firstBeatSec: 0.25, firstBarSec: 1.25 }
const bands = (duration: number): Bands => ({
  samplesPerBucket: 1,
  low: new Float32Array(duration * rate),
  mid: new Float32Array(duration * rate),
  high: new Float32Array(duration * rate)
})

test('ignores silence and keeps the opening mix going past the first bass change', () => {
  const track = bands(190)
  track.high.fill(0.3, 5.25 * rate, 181.25 * rate)
  track.low.fill(0.75, 21.25 * rate, 157.25 * rate)
  track.low.fill(0, 90 * rate, 110 * rate) // a breakdown in the middle
  const cues = mixCues(track, rate, 190, grid)
  expect(cues.map((c) => c.name)).toEqual(['Mix in', 'Fully in', 'Mix out', 'Fully out'])
  expect(cues.map((c) => c.sec)).toEqual([5.25, 69.25, 121.25, 179.25])
  const old = [5.25, 21.25, 157.25, 179.25].map((sec, i) => ({ ...cues[i], sec }))
  expect(matchesOldMixCues(old, track, rate, 190, grid)).toBe(true)
  for (const edit of [{ sec: 22 }, { name: 'Intro' }, { color: '#ffffff' }]) {
    const changed = old.map((c, i) => (i === 1 ? { ...c, ...edit } : c))
    expect(matchesOldMixCues(changed, track, rate, 190, grid)).toBe(false)
  }
  expect(matchesOldMixCues(old.slice(0, 3), track, rate, 190, grid)).toBe(false)
})

test('does not skip the opening sound when the first downbeat is later', () => {
  const track = bands(193)
  track.low.fill(0.5)
  const cues = mixCues(track, rate, 193, grid)
  expect(cues[0].sec).toBe(0)
  expect(cues[1].sec).toBe(64)
  expect((cues[2].sec - 1.25) % 8).toBe(0)
  expect(cues[3].sec).toBe(191.25)
})

test.each([
  [300, 128, 32, 60],
  [360, 128, 32, 60],
  [420, 128, 64, 90],
  [400, 120, 64, 64],
  [400, 144, 64, 80],
  [320, 96, 32, 80]
])('%is at %i BPM uses %i bars in and %is out', (length, bpm, barsIn, remaining) => {
  const track = bands(length)
  track.low.fill(0.8)
  const [a, b, c, d] = mixCues(track, rate, length, { bpm, firstBeatSec: 0 })
  expect(b.sec - a.sec).toBeCloseTo((barsIn * 240) / bpm)
  expect(length - c.sec).toBeCloseTo(remaining)
  expect(d.sec).toBeGreaterThan(c.sec)
  expect(d.sec).toBeLessThan(length)
})

test('the outro stays on phrase and inside the time window for uneven track endings', () => {
  const track = bands(421)
  track.mid.fill(0.6)
  for (const bpm of [84, 115.3, 122, 127.99, 128, 132, 140, 174]) {
    const [a, b, c, d] = mixCues(track, rate, 421, { ...grid, bpm })
    expect(((b.sec - a.sec) * bpm) / 240).toBeCloseTo(64)
    expect(421 - c.sec).toBeGreaterThanOrEqual(60)
    expect(421 - c.sec).toBeLessThanOrEqual(90)
    const phrase = ((c.sec - grid.firstBarSec) * bpm) / (16 * 60)
    expect(phrase).toBeCloseTo(Math.round(phrase))
    expect(d.sec).toBeGreaterThan(c.sec)
  }
})

test.each([256, 1024])('quiet hats before the kick at %i samples per bucket', (size) => {
  const sampleRate = 44100
  const audio = new Float32Array(25 * sampleRate)
  for (let i = 0; i < audio.length; i++) {
    const t = i / sampleRate
    const hat = t >= 0.75 && (t - 0.75) % 0.5 < 0.03
    audio[i] =
      (hat ? 0.025 * Math.sin(t * 2 * Math.PI * 8500) : 0) +
      (t >= 8 ? 0.85 * Math.sin(t * 2 * Math.PI * 60) : 0)
  }
  const zoom = computeBands([audio], sampleRate, size)
  expect(mixCues(zoom, sampleRate, 25, grid)[0].sec).toBeCloseTo(0.75, 3)
})

test('a pad swelling before the drums does not win over the first snare', () => {
  const track = bands(240)
  for (let i = 0; i < 400; i++) track.low[i] = i / 1000
  for (let i = 425; i < 1600; i += 100) track.mid[i] = 0.1
  track.low.fill(1, 1600)
  const [a, b] = mixCues(track, rate, 240, grid)
  expect(a.sec).toBe(4.25)
  expect(b.sec).toBe(68.25)
})

test('without a grid, follows audible structure instead of assuming a tempo', () => {
  const track = bands(90)
  track.mid.fill(0.2, 2 * rate, 88 * rate)
  track.mid.fill(0.9, 10 * rate, 76 * rate)
  const [start, fullyIn, out, end] = mixCues(track, rate, 90, null)
  expect(start.sec).toBe(2)
  expect(fullyIn.sec).toBe(10)
  expect(Math.abs(out.sec - 76)).toBeLessThan(0.25)
  expect(end.sec).toBeLessThan(88)
})

test.each([0.2, 2.4, 6, 12.1, 60])(
  'all four points are ordered and playable on a %is edit',
  (duration) => {
    const track = bands(duration)
    track.low.fill(0.7)
    const times = mixCues(track, rate, duration, grid).map((cue) => cue.sec)
    expect(times).toHaveLength(4)
    expect(times.every((t, i) => t >= 0 && t < duration && (i === 0 || t > times[i - 1]))).toBe(
      true
    )
  }
)

test('no points for empty, silent or unusable waveforms', () => {
  expect(mixCues(bands(0), rate, 0, grid)).toEqual([])
  expect(mixCues(bands(10), rate, 10, grid)).toEqual([])
  const track = bands(10)
  track.mid.fill(0.8)
  expect(mixCues(track, 0, 10, null)).toEqual([])
})

test('only fills free pads A-D, keeping imported and hand-made cues across repeated analysis', () => {
  const track = bands(90)
  track.mid.fill(0.8)
  const proposed = mixCues(track, rate, 90, grid)
  const old = Array<HotCue | null>(8).fill(null)
  old[1] = { name: 'Vocal', color: '#ff00ff', sec: 14 }
  old[5] = { name: 'Break', color: null, sec: 42 }
  const filled = mergeMixCues(old, proposed)
  expect(filled).toEqual([proposed[0], old[1], proposed[2], proposed[3], null, old[5], null, null])
  expect(old[0]).toBeNull()
  expect(mergeMixCues(filled, proposed)).toEqual(filled)
  expect(mergeMixCues(old, [])).toEqual(old)
})
