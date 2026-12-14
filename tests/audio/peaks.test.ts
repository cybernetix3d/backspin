import { expect, test } from 'vitest'
import { computePeaks } from '../../src/audio/peaks'

function alternating(n: number): Float32Array {
  const a = new Float32Array(n)
  for (let i = 0; i < n; i++) a[i] = i % 2 === 0 ? 0.5 : -0.25
  return a
}

test('buckets hold the extremes', () => {
  const p = computePeaks([alternating(1000)], 100)
  expect(p.samplesPerBucket).toBe(100)
  expect(p.max).toHaveLength(10)
  expect(p.min).toHaveLength(10)
  for (let i = 0; i < 10; i++) {
    expect(p.max[i]).toBe(0.5)
    expect(p.min[i]).toBe(-0.25)
  }
})

test('stereo takes the extremes across channels', () => {
  const left = new Float32Array(200).fill(0.1)
  const right = new Float32Array(200).fill(-0.7)
  const p = computePeaks([left, right], 100)
  expect(p.max[0]).toBeCloseTo(0.1, 6)
  expect(p.min[1]).toBeCloseTo(-0.7, 6)
})

test('a final partial bucket is included', () => {
  const p = computePeaks([alternating(250)], 100)
  expect(p.max).toHaveLength(3)
  expect(p.max[2]).toBe(0.5)
})

test('empty input gives empty peaks', () => {
  expect(computePeaks([], 100).max).toHaveLength(0)
  expect(computePeaks([new Float32Array(0)], 100).max).toHaveLength(0)
})
