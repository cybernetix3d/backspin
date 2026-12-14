import { expect, test } from 'vitest'
import { faderToRate } from '../../../src/audio/core/tempo'

test('centre is normal speed', () => {
  expect(faderToRate(0.5, 0.1)).toBe(1)
})

test('top of the fader is slower, bottom is faster', () => {
  expect(faderToRate(0, 0.1)).toBeCloseTo(0.9, 12)
  expect(faderToRate(1, 0.1)).toBeCloseTo(1.1, 12)
  expect(faderToRate(0, 0.06)).toBeCloseTo(0.94, 12)
  expect(faderToRate(1, 0.16)).toBeCloseTo(1.16, 12)
})

test('wide range reaches a full stop and double speed', () => {
  expect(faderToRate(0, 1.0)).toBe(0)
  expect(faderToRate(1, 1.0)).toBe(2)
})

test('out-of-range fader values are clamped', () => {
  expect(faderToRate(-1, 0.1)).toBeCloseTo(0.9, 12)
  expect(faderToRate(7, 0.1)).toBeCloseTo(1.1, 12)
})
