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

  test('puts the drop on the beat the bass comes back, not the bar line', () => {
    // Bars every 2 s from 0, so 97 s is 2 beats after the bar line at 96.
    const drops = findDrops(bass(192, [[64, 97]]), BUCKET, GRID, 192)
    expect(drops).toEqual([97])
  })

  test('picks the biggest step in bass, not the first beat that passes', () => {
    // The drop is louder than the rest of the track, so beats a few seconds before it already
    // have enough bass after them to pass. The bass still only comes in at 97.
    const low = bass(192, [[64, 97]])
    low.fill(1.5, Math.round(97 / BUCKET), Math.round(113 / BUCKET))
    expect(findDrops(low, BUCKET, GRID, 192)).toEqual([97])
  })

  test('lands on the onset beat even when its bass after is just under the loud level', () => {
    // The first beat of the drop is softer, so the bass after 96 is about 2% under the loud level
    // and only 96.5 passes in full. The bass still comes in at 96.
    const low = bass(192, [[64, 96]])
    low.fill(0.7, Math.round(96 / BUCKET), Math.round(96.5 / BUCKET))
    low.fill(0.99, Math.round(96.5 / BUCKET), Math.round(112 / BUCKET))
    low.fill(2, Math.round(112 / BUCKET), Math.round(128 / BUCKET))
    expect(findDrops(low, BUCKET, GRID, 192)).toEqual([96])
  })

  test('finds two drops exactly 32 bars apart on their onset beats', () => {
    // The first drop is the softer one above; the second comes in cleanly 64 s (32 bars) later.
    const low = bass(240, [
      [64, 96],
      [152, 160]
    ])
    low.fill(0.7, Math.round(96 / BUCKET), Math.round(96.5 / BUCKET))
    low.fill(0.99, Math.round(96.5 / BUCKET), Math.round(112 / BUCKET))
    low.fill(2, Math.round(112 / BUCKET), Math.round(128 / BUCKET))
    expect(findDrops(low, BUCKET, GRID, 240)).toEqual([96, 160])
  })

  test('allows a bar of slack in the gap between drops', () => {
    // 160 is 31.75 bars after 96.5: a beat short of 32, still its own drop.
    const low = bass(240, [
      [64, 96.5],
      [152, 160]
    ])
    expect(findDrops(low, BUCKET, GRID, 240)).toEqual([96.5, 160])
  })

  test.each([
    [2.5, 97],
    [3, 97],
    [2.5, 96],
    [3, 96]
  ])('finds a drop at %s times the loud level on its onset beat, %s s', (level, onset) => {
    // So loud that beats up to 8 bars before the onset already have enough bass after them to pass.
    const low = bass(192, [[64, onset]])
    low.fill(level, Math.round(onset / BUCKET), Math.round((onset + 16) / BUCKET))
    expect(findDrops(low, BUCKET, GRID, 192)).toEqual([onset])
  })

  test('needs a full window', () => {
    const drops = findDrops(bass(192, [[176, 184]]), BUCKET, GRID, 192)
    expect(drops).not.toContain(184)
  })
})
