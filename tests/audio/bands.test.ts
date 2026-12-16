import { expect, test } from 'vitest'
import { computeBands, shrinkBands } from '../../src/audio/bands'

const SR = 44100
const tone = (hz: number, seconds = 1): Float32Array =>
  Float32Array.from({ length: SR * seconds }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / SR))
const middle = (a: Float32Array): number => a[a.length >> 1]

test.each([
  [50, 'low'],
  [800, 'mid'],
  [9000, 'high']
] as const)('a %d Hz tone shows up most as %s', (hz, band) => {
  const b = computeBands([tone(hz)], SR, 1024)
  const sizes = { low: middle(b.low), mid: middle(b.mid), high: middle(b.high) }
  expect(sizes[band]).toBeGreaterThan(0.3)
  for (const other of ['low', 'mid', 'high'] as const) {
    if (other !== band) expect(sizes[other]).toBeLessThan(sizes[band] * 0.6)
  }
})

test('covers the last part-filled stretch, and copes with nothing at all', () => {
  expect(computeBands([new Float32Array(250)], SR, 100).low).toHaveLength(3)
  expect(computeBands([], SR, 100).low).toHaveLength(0)
  expect(shrinkBands(computeBands([], SR, 100), 10).low).toHaveLength(0)
})

test('shrinking shows a short hit without letting it take over', () => {
  const low = new Float32Array(1000)
  low[503] = 0.9
  const small = shrinkBands(
    { low, mid: new Float32Array(1000), high: new Float32Array(1000), samplesPerBucket: 10 },
    100
  )
  expect(small.low).toHaveLength(100)
  expect(small.low[50]).toBeGreaterThan(0.3)
  expect(small.low[50]).toBeLessThan(0.5)
  expect(small.low[49]).toBe(0)
  expect(small.samplesPerBucket).toBe(100)
})
