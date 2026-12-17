import { describe, expect, test } from 'vitest'
import {
  foldBpm,
  foldGrid,
  parseBpm,
  respaceGrid,
  TapTempo,
  withOwnGrid
} from '../../src/renderer/src/tempo'

describe('BPM ranges', () => {
  test('a tempo is doubled or halved into the range', () => {
    expect(foldBpm(87, [88, 175])).toBe(174)
    expect(foldBpm(174, [70, 140])).toBe(87)
    expect(foldBpm(128, [70, 140])).toBe(128)
    expect(foldBpm(70, [100, 200])).toBe(140)
    expect(foldBpm(240, [100, 200])).toBe(120)
    // Both ends are in the range.
    expect(foldBpm(140, [70, 140])).toBe(140)
    expect(foldBpm(88, [88, 175])).toBe(88)
  })

  test('the grid keeps its bars where they were', () => {
    const grid = { bpm: 172, firstBeatSec: 0.1, firstBarSec: 1.5 }
    const half = foldGrid(grid, [70, 140])
    expect(half.bpm).toBe(86)
    expect(half.firstBarSec).toBe(1.5)
    // The first beat is the earliest one in step with the bar start.
    const beat = 60 / 86
    expect(half.firstBeatSec).toBeGreaterThanOrEqual(0)
    expect(half.firstBeatSec).toBeLessThan(beat)
    expect(((1.5 - half.firstBeatSec) / beat) % 1).toBeCloseTo(0)
    // Already in range: the same grid.
    expect(foldGrid(grid, [88, 175])).toBe(grid)
  })
})

describe('set BPM', () => {
  test('keeps the first beat and spaces the rest out at the new tempo', () => {
    const grid = { bpm: 120, firstBeatSec: 0.25, firstBarSec: 0.25 + 2 * 0.5 }
    const out = respaceGrid(grid, 125)
    expect(out.bpm).toBe(125)
    expect(out.firstBeatSec).toBe(0.25)
    // The bar still starts two beats after the first beat.
    expect(out.firstBarSec).toBeCloseTo(0.25 + 2 * (60 / 125))
  })

  test('typed tempos are checked', () => {
    expect(parseBpm(' 126,5 ')).toBe(126.5)
    expect(parseBpm('128.004')).toBe(128)
    expect(parseBpm('abc')).toBeNull()
    expect(parseBpm('5')).toBeNull()
    expect(parseBpm('999')).toBeNull()
  })

  test('a grid set in Backspin wins; a tempo alone re-spaces the one found', () => {
    const found = { bpm: 128, firstBeatSec: 0.2, firstBarSec: 0.2 }
    expect(withOwnGrid(null, found)).toBe(found)
    expect(withOwnGrid({ bpm: 100, firstBeatSec: 1, firstBarSec: null }, found)).toEqual({
      bpm: 100,
      firstBeatSec: 1
    })
    expect(withOwnGrid({ bpm: 64, firstBeatSec: null, firstBarSec: null }, found)).toMatchObject({
      bpm: 64,
      firstBeatSec: 0.2
    })
    expect(withOwnGrid({ bpm: 64, firstBeatSec: null, firstBarSec: null }, null)).toBeNull()
  })
})

describe('tap BPM', () => {
  test('averages the last 8 taps', () => {
    const tap = new TapTempo()
    expect(tap.tap(1000)).toBeNull()
    // Four slow taps, then eight at 120 BPM: only the last eight count.
    let t = 1000
    for (let i = 0; i < 3; i++) tap.tap((t += 600))
    for (let i = 0; i < 8; i++) tap.tap((t += 500))
    expect(tap.count).toBe(8)
    expect(tap.bpm).toBe(120)
  })

  test('a long pause starts again', () => {
    const tap = new TapTempo()
    tap.tap(0)
    tap.tap(400)
    expect(tap.bpm).toBe(150)
    tap.tap(5000)
    expect(tap.count).toBe(1)
    expect(tap.bpm).toBeNull()
    expect(tap.tap(5480)).toBe(125)
  })

  test('uneven taps are averaged', () => {
    const tap = new TapTempo()
    ;[0, 480, 1000, 1490, 2000].forEach((ms) => tap.tap(ms))
    expect(tap.bpm).toBe(120)
  })
})
