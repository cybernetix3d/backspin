import { expect, test } from 'vitest'
import type { Bands } from '../../src/audio/bands'
import { mergeMixCues, mixCues } from '../../src/audio/mixCues'
import type { HotCue } from '../../src/shared/types'

const rate = 100
const grid = { bpm: 120, firstBeatSec: 0.25, firstBarSec: 1.25 }
const bands = (duration: number): Bands => ({
  samplesPerBucket: 1,
  low: new Float32Array(duration * rate),
  mid: new Float32Array(duration * rate),
  high: new Float32Array(duration * rate)
})

test('skips silence, hears a percussion intro and outro, and finds the sustained bass changes', () => {
  const track = bands(190)
  track.high.fill(0.3, 5.25 * rate, 181.25 * rate)
  track.low.fill(0.75, 21.25 * rate, 157.25 * rate)
  track.low.fill(0, 90 * rate, 110 * rate) // a breakdown in the middle
  const cues = mixCues(track, rate, 190, grid)
  expect(cues.map((c) => c.name)).toEqual(['Mix in', 'Fully in', 'Mix out', 'Fully out'])
  expect(cues.map((c) => c.sec)).toEqual([5.25, 21.25, 157.25, 179.25])
})

test('prefers phrases on a steady track and adjusts all cues to the downbeat', () => {
  const track = bands(193)
  track.low.fill(0.5)
  const cues = mixCues(track, rate, 193, grid)
  expect(cues[0].sec).toBe(1.25)
  expect(cues[1].sec).toBe(1.25 + 16 * 2)
  expect((cues[2].sec - 1.25) % 8).toBe(0)
  expect(cues[3].sec).toBe(191.25)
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
