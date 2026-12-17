import { describe, expect, test } from 'vitest'
import { findKey } from '../../src/audio/key'
import { keyName } from '../../src/shared/key'

const SR = 44100
const CHORDS = {
  major: [
    [0, 4, 7],
    [5, 9, 12],
    [7, 11, 14],
    [0, 4, 7]
  ],
  minor: [
    [0, 3, 7],
    [8, 12, 15],
    [5, 8, 12],
    [0, 3, 7]
  ]
}

/** A chord loop with a bassline, kick and noise. `cents` detunes the whole thing. */
function music(key: number, cents = 0): Float32Array {
  const out = new Float32Array(SR * 16)
  const chords = CHORDS[key >= 12 ? 'minor' : 'major']
  const hz = (semitone: number): number =>
    261.63 * 2 ** (((key % 12) + semitone + cents / 100) / 12)
  let seed = 7
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    const chord = chords[Math.floor(t / 2) % 4]
    let v = 0.25 * Math.sin(2 * Math.PI * hz(chord[0] - 24) * t)
    for (const n of chord)
      for (const h of [1, 2, 3]) v += (0.1 / h) * Math.sin(2 * Math.PI * hz(n) * h * t)
    const beat = t % 0.5
    v += 0.6 * Math.exp(-beat * 20) * Math.sin(2 * Math.PI * 52 * beat)
    seed = (seed * 16807) % 2147483647
    out[i] = v + (seed / 2147483647 - 0.5) * 0.05
  }
  return out
}

describe('findKey', () => {
  test('finds all 24 keys', () => {
    const wrong = Array.from({ length: 24 }, (_, k) => k).filter(
      (k) => findKey([music(k)], SR) !== k
    )
    expect(wrong.map(keyName)).toEqual([])
  }, 30000)
  test('copes with music tuned a little off', () => {
    expect(findKey([music(21, 30)], SR)).toBe(21)
    expect(findKey([music(21, -30)], SR)).toBe(21)
  })
  test('silence, noise and very short sounds have no key', () => {
    let seed = 3
    const noise = Float32Array.from(
      { length: SR * 20 },
      () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
    )
    expect(findKey([new Float32Array(SR * 20)], SR)).toBeNull()
    expect(findKey([noise], SR)).toBeNull()
    expect(findKey([music(0).slice(0, SR * 2)], SR)).toBeNull()
    expect(findKey([], SR)).toBeNull()
  })
})
