import { describe, expect, test } from 'vitest'
import { DeckEffects } from '../../../src/audio/core/effects'
import { Mixer } from '../../../src/audio/core/mix'
import { DeckTransport } from '../../../src/audio/core/transport'
import type { FxKind } from '../../../src/shared/fx'

const SR = 48000
const BLOCK = 128
/** At 120 BPM a beat is half a second. */
const BEAT = SR / 2

/** The deck's sound: each sample's value says when it was played, so we can see where we are. */
const at = (frame: number): number => 0.1 + frame / SR / 100

const setting = (kind: FxKind | null, beats: number): Parameters<DeckEffects['set']>[0] => ({
  kind,
  beats,
  depth: 1,
  bpm: 120,
  firstBeatSec: 0
})

/** Feeds the deck's sound through the pad effects, `frames` at a time, from `from`. */
function feed(fx: DeckEffects, from: number, frames: number, speed = 1): Float32Array {
  const out = new Float32Array(frames)
  const l = new Float32Array(BLOCK)
  const r = new Float32Array(BLOCK)
  for (let k = 0; k < frames; k += BLOCK) {
    for (let i = 0; i < BLOCK; i++) l[i] = r[i] = at(from + k + i)
    fx.runPads(l, r, speed)
    out.set(l.subarray(0, Math.min(BLOCK, frames - k)), k)
  }
  return out
}

describe('roll', () => {
  test('repeats the last beats while held, then carries on where the track is', () => {
    const fx = new DeckEffects(SR)
    const start = 2 * SR
    feed(fx, 0, start)
    fx.set(setting('roll', 0.5))
    const len = BEAT / 2
    const held = feed(fx, start, 3 * len)
    // After the 5 ms fade in, it plays the quarter second before the press, over and over.
    for (const j of [1000, 5000, 11000, len + 1000, 2 * len + 7000]) {
      expect(held[j]).toBeCloseTo(at(start - len + (j % len)), 6)
    }
    fx.set(setting(null, 0.5))
    const after = start + 3 * len
    const out = feed(fx, after, SR / 10)
    // Slip: once faded back, it is the track exactly where it has got to underneath.
    for (let j = 240; j < out.length; j++) expect(out[j]).toBe(Math.fround(at(after + j)))
  })

  test('follows the deck tempo: a beat is shorter when the deck is faster', () => {
    const fx = new DeckEffects(SR)
    feed(fx, 0, SR)
    fx.set(setting('roll', 1))
    const len = Math.round(BEAT / 1.25)
    const held = feed(fx, SR, 2 * len, 1.25)
    expect(held[len + 1000]).toBeCloseTo(at(SR - len + 1000), 6)
  })

  test('the deck keeps playing underneath', () => {
    const m = new Mixer(SR)
    const decks = [new DeckTransport(SR), new DeckTransport(SR)] as [DeckTransport, DeckTransport]
    decks[0].load([new Float32Array(10 * SR).fill(0.2)], SR)
    decks[0].apply({ type: 'play', deck: 0 })
    const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
    for (let k = 0; k < 375; k++) m.render(decks, out) // 1 second
    m.setFx(0, setting('roll', 1))
    for (let k = 0; k < 750; k++) m.render(decks, out)
    m.setFx(0, setting(null, 1))
    expect(decks[0].state().positionSec).toBeCloseTo(3, 6)
  })
})

describe('brake', () => {
  test('slows to silence over the beats, then comes back in time', () => {
    const fx = new DeckEffects(SR)
    const start = SR
    feed(fx, 0, start)
    fx.set(setting('brake', 1))
    const stop = BEAT
    const braking = feed(fx, start, 2 * stop)
    // Halfway, half speed: it has fallen behind by t * t / (2 * stop).
    const t = stop / 2
    expect(braking[t]).toBeCloseTo(at(start + t - (t * t) / (2 * stop)), 4)
    // Slower and slower: each stretch of output covers less of the track.
    expect(braking[t] - braking[0]).toBeGreaterThan(braking[stop * 0.6] - braking[t / 5])
    // Fades away as it stops, and is silent once stopped.
    expect(Math.abs(braking[Math.round(stop * 0.95)])).toBeLessThan(0.2 * at(start))
    for (let j = stop; j < braking.length; j++) expect(braking[j]).toBe(0)
    fx.set(setting(null, 1))
    const after = start + 2 * stop
    const out = feed(fx, after, SR / 10)
    for (let j = 240; j < out.length; j++) expect(out[j]).toBe(Math.fround(at(after + j)))
  })

  test('let go early, it comes back in time straight away', () => {
    const fx = new DeckEffects(SR)
    feed(fx, 0, SR)
    fx.set(setting('brake', 4))
    feed(fx, SR, SR / 4)
    fx.set(setting(null, 4))
    const from = SR + SR / 4
    const out = feed(fx, from, SR / 10)
    for (let j = 240; j < out.length; j++) expect(out[j]).toBe(Math.fround(at(from + j)))
  })
})

describe('pad effects and Beat FX', () => {
  test('changing the depth of a held roll does not restart it', () => {
    const fx = new DeckEffects(SR)
    feed(fx, 0, SR)
    fx.set(setting('roll', 1))
    feed(fx, SR, 1024)
    fx.set({ ...setting('roll', 1), depth: 0.3 })
    const out = feed(fx, SR + 1024, 1024)
    expect(out[500]).toBeCloseTo(at(SR - BEAT + 1524), 6)
  })
})
