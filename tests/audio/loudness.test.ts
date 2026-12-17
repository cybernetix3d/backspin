import { describe, expect, it } from 'vitest'
import {
  AUTO_GAIN_MAX_DB,
  AUTO_GAIN_TARGET_DB,
  autoGainFor,
  loudnessDb
} from '../../src/audio/loudness'

const RATE = 8000
const sine = (seconds: number, amp: number): Float32Array =>
  Float32Array.from(
    { length: seconds * RATE },
    (_, i) => amp * Math.sin((2 * Math.PI * 440 * i) / RATE)
  )
const join = (...parts: Float32Array[]): Float32Array => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

describe('loudness', () => {
  it('reads a full-scale sine at about -3 dB', () => {
    const s = sine(4, 1)
    expect(loudnessDb([s, s], RATE)).toBeCloseTo(-3.01, 1)
  })

  it('half the level is 6 dB quieter', () => {
    const a = loudnessDb([sine(4, 1)], RATE)!
    const b = loudnessDb([sine(4, 0.5)], RATE)!
    expect(a - b).toBeCloseTo(6.02, 1)
  })

  it('a quiet intro and silence do not make a track read quieter', () => {
    const body = sine(8, 1)
    const withIntro = join(new Float32Array(4 * RATE), sine(4, 0.05), body)
    expect(loudnessDb([withIntro], RATE)).toBeCloseTo(loudnessDb([body], RATE)!, 1)
  })

  it('silence has no loudness and gets no gain', () => {
    expect(loudnessDb([new Float32Array(RATE * 2)], RATE)).toBeNull()
    expect(autoGainFor(null)).toBe(1)
  })
})

describe('auto gain', () => {
  it('brings a track to the target', () => {
    expect(20 * Math.log10(autoGainFor(AUTO_GAIN_TARGET_DB + 4))).toBeCloseTo(-4)
    expect(autoGainFor(AUTO_GAIN_TARGET_DB)).toBeCloseTo(1)
  })

  it('never moves more than the limit', () => {
    expect(20 * Math.log10(autoGainFor(-60))).toBeCloseTo(AUTO_GAIN_MAX_DB)
    expect(20 * Math.log10(autoGainFor(10))).toBeCloseTo(-AUTO_GAIN_MAX_DB)
  })
})
