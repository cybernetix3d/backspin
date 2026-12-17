import { describe, expect, test } from 'vitest'
import { DeckEffects } from '../../../src/audio/core/effects'
import type { FxKind } from '../../../src/shared/fx'

const SR = 48000
const N = 128

/** Feeds `input(i)` through and returns the left output. */
function play(fx: DeckEffects, frames: number, input: (i: number) => number, from = 0, speed = 1): Float32Array {
  const out = new Float32Array(frames)
  for (let at = 0; at < frames; at += N) {
    const l = new Float32Array(N).map((_, i) => input(from + at + i))
    const r = l.slice()
    fx.run(l, r, (from + at) / SR, speed)
    out.set(l.subarray(0, Math.min(N, frames - at)), at)
  }
  return out
}
const on = (kind: FxKind | null, beats = 1, depth = 1): Parameters<DeckEffects['set']>[0] => ({ kind, beats, depth, bpm: 120, firstBeatSec: 0 })
const peak = (a: Float32Array): number => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0)

describe('DeckEffects', () => {
  test('off changes nothing at all', () => {
    const tone = (i: number): number => Math.sin(i / 10)
    const out = play(new DeckEffects(SR), 1280, tone)
    for (let i = 0; i < out.length; i++) expect(out[i]).toBe(Math.fround(tone(i)))
  })

  test('echo repeats one beat later, and sooner when the deck runs faster', () => {
    for (const speed of [1, 1.25]) {
      const fx = new DeckEffects(SR)
      fx.set(on('echo'))
      play(fx, 1280 * 2, () => 0)
      const out = play(fx, SR, (i) => (i === 0 ? 1 : 0), 0, speed)
      expect(out[Math.round(SR / 2 / speed)]).toBeCloseTo(1, 2)
    }
  })

  test('echo and reverb ring out after being turned off, then stop', () => {
    for (const kind of ['echo', 'reverb'] as const) {
      const fx = new DeckEffects(SR)
      fx.set(on(kind, 0.5))
      play(fx, SR, (i) => Math.sin(i / 10))
      fx.set(on(null))
      expect(peak(play(fx, SR / 4, () => 0))).toBeGreaterThan(0.01)
      play(fx, SR * 12, () => 0)
      expect(peak(play(fx, SR, () => 0))).toBeLessThan(1e-4)
    }
  })

  test('trans is silent for the second half of each step', () => {
    const fx = new DeckEffects(SR)
    fx.set(on('trans'))
    play(fx, SR, () => 1)
    const out = play(fx, SR / 2, () => 1, SR)
    expect(out[6000]).toBeCloseTo(1, 3)
    expect(out[18000]).toBeCloseTo(0, 3)
  })

  test('no effect runs away at full depth', () => {
    for (const kind of ['echo', 'reverb', 'flanger', 'trans'] as const) {
      const fx = new DeckEffects(SR)
      fx.set(on(kind, 0.25))
      expect(peak(play(fx, SR * 10, (i) => Math.sin(i / 30)))).toBeLessThan(4)
    }
  })
})
