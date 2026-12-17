import { expect, test } from 'vitest'
import { BUILD_PADS, laneAt } from '../../src/shared/build'

test('BUILD_PADS has 8 recipes, the bottom row the top row at 16 bars', () => {
  expect(BUILD_PADS.map((r) => r.kind)).toEqual([
    'build',
    'riser',
    'roll',
    'wash',
    'build',
    'riser',
    'roll',
    'wash'
  ])
  expect(BUILD_PADS.map((r) => r.bars)).toEqual([8, 8, 8, 8, 16, 16, 16, 16])
})

test('linear lanes interpolate', () => {
  expect(
    laneAt(
      'reverb',
      [
        [0, 0],
        [1, 0.6]
      ],
      0.5
    )
  ).toBeCloseTo(0.3)
})

test('stepped lanes hold', () => {
  const lane = [
    [0, 1],
    [0.5, 0.5],
    [0.75, 0.25]
  ] as const
  expect(laneAt('echoBeats', lane, 0.74)).toBe(0.5)
  expect(laneAt('echoBeats', lane, 0.75)).toBe(0.25)
})

test('outside the build', () => {
  const lane = [
    [0, 0],
    [1, 0.6]
  ] as const
  expect(laneAt('reverb', lane, -0.1)).toBe(0)
  expect(laneAt('reverb', lane, 1.2)).toBe(0.6)
  expect(laneAt('reverb', undefined, 0.5)).toBe(0)
})
