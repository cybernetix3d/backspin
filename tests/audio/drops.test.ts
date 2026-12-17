import { describe, expect, test } from 'vitest'
import { findDrops } from '../../src/audio/drops'

const BUCKET = 0.05
const GRID = { bpm: 120, firstBeatSec: 0 }

/** A made-up bass band: loud everywhere except the given quiet stretches, in seconds. */
function bass(seconds: number, quiet: [number, number][]): Float32Array {
  const out = new Float32Array(Math.round(seconds / BUCKET)).fill(1)
  for (const [from, to] of quiet) out.fill(0.1, Math.round(from / BUCKET), Math.round(to / BUCKET))
  return out
}

describe('findDrops', () => {
  test('finds the drop after a breakdown', () => {
    const drops = findDrops(bass(192, [[64, 96]]), BUCKET, GRID, 192)
    expect(drops).toEqual([96])
    expect(96 % 8).toBe(0)
  })

  test('ignores a return to only half the loud level', () => {
    const low = bass(192, [[64, 96]])
    low.fill(0.5, Math.round(96 / BUCKET), Math.round(112 / BUCKET))
    low.fill(0.5, Math.round(128 / BUCKET), Math.round(192 / BUCKET))
    low.fill(0.1, Math.round(64 / BUCKET), Math.round(96 / BUCKET))
    expect(findDrops(low, BUCKET, GRID, 192)).toEqual([])
  })

  test('ignores a phrase where the bass was already there', () => {
    expect(findDrops(bass(192, []), BUCKET, GRID, 192)).toEqual([])
  })

  test('keeps found drops 32 bars apart', () => {
    const low = bass(240, [[88, 96], [128, 136], [160, 168]])
    expect(findDrops(low, BUCKET, GRID, 240)).toEqual([96, 168])
  })

  test('respects the bar offset', () => {
    const grid = { bpm: 120, firstBeatSec: 0, firstBarSec: 2 }
    const drops = findDrops(bass(192, [[90, 98]]), BUCKET, grid, 192)
    expect(drops).toContain(98)
    for (const d of drops) expect((d - 2) % 8).toBe(0)
  })

  test('needs a full window', () => {
    const drops = findDrops(bass(192, [[176, 184]]), BUCKET, GRID, 192)
    expect(drops).not.toContain(184)
  })
})
