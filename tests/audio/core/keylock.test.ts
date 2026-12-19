import { describe, expect, test } from 'vitest'
import { DeckTransport } from '../../../src/audio/core/transport'
import type { DeckId, EngineCommand } from '../../../src/shared/types'

const SR = 48000
const BLOCK = 128
const deck: DeckId = 0

/** `seconds` of a sine at `hz`, then `silence` seconds of nothing. */
function sine(hz: number, seconds: number, silence = 0, amp = 0.5): Float32Array {
  const a = new Float32Array(Math.round((seconds + silence) * SR))
  const n = Math.round(seconds * SR)
  for (let i = 0; i < n; i++) a[i] = amp * Math.sin((2 * Math.PI * hz * i) / SR)
  return a
}

function deckWith(track: Float32Array, ...cmds: EngineCommand[]): DeckTransport {
  const t = new DeckTransport(SR)
  expect(t.load([track, track], SR)).toBe(true)
  for (const c of cmds) t.apply(c as Parameters<DeckTransport['apply']>[0])
  return t
}

/** Plays `seconds` of output and returns the left channel. */
function render(t: DeckTransport, seconds: number): Float32Array {
  const blocks = Math.ceil((seconds * SR) / BLOCK)
  const out = new Float32Array(blocks * BLOCK)
  const l = new Float32Array(BLOCK)
  const r = new Float32Array(BLOCK)
  for (let k = 0; k < blocks; k++) {
    t.process(l, r)
    out.set(l, k * BLOCK)
  }
  return out
}

/** Frequency from rising zero crossings, interpolated, between `from` and `to` seconds. */
function frequency(x: Float32Array, from: number, to: number): number {
  let first = -1
  let last = -1
  let count = 0
  for (let i = Math.round(from * SR); i < Math.round(to * SR) - 1; i++) {
    if (x[i] <= 0 && x[i + 1] > 0) {
      const at = i + x[i] / (x[i] - x[i + 1])
      if (first < 0) first = at
      last = at
      count++
    }
  }
  return ((count - 1) * SR) / (last - first)
}

/** Loudness (RMS) in 10 ms windows between `from` and `to` seconds. */
function windows(x: Float32Array, from: number, to: number): number[] {
  const w = SR / 100
  const out: number[] = []
  for (let s = Math.round(from * SR); s + w <= to * SR; s += w) {
    let sum = 0
    for (let i = s; i < s + w; i++) sum += x[i] * x[i]
    out.push(Math.sqrt(sum / w))
  }
  return out
}

/** The first time after `from` seconds that the sound stays under -60 dB for 20 ms. */
function silentFrom(x: Float32Array, from: number): number {
  const need = SR * 0.02
  let quiet = 0
  for (let i = Math.round(from * SR); i < x.length; i++) {
    quiet = Math.abs(x[i]) < 0.0005 ? quiet + 1 : 0
    if (quiet >= need) return (i - need + 1) / SR
  }
  return Infinity
}

const play: EngineCommand = { type: 'play', deck }

describe('key lock', () => {
  test('keeps the pitch when the tempo goes up', () => {
    const t = deckWith(
      sine(440, 4),
      { type: 'keyLock', deck, on: true },
      { type: 'setRate', deck, rate: 1.1 },
      play
    )
    const out = render(t, 2)
    expect(frequency(out, 0.2, 2)).toBeCloseTo(440, 0)
    // The tempo still changes: two seconds of output covered 2.2 seconds of track.
    expect(t.state().positionSec).toBeCloseTo((Math.ceil((2 * SR) / BLOCK) * BLOCK * 1.1) / SR, 6)
    expect(t.state().keyLock).toBe(true)
  })

  test('without it, the pitch rises with the tempo', () => {
    const t = deckWith(sine(440, 4), { type: 'setRate', deck, rate: 1.1 }, play)
    expect(frequency(render(t, 2), 0.2, 2)).toBeCloseTo(484, 0)
  })

  test('keeps pitch and level when the stereo channels cancel in mono', () => {
    const left = sine(440, 3)
    const t = new DeckTransport(SR)
    t.load([left, left.map((x) => -x)], SR)
    t.apply({ type: 'keyLock', deck, on: true })
    t.apply({ type: 'setRate', deck, rate: 1.1 })
    t.apply(play)
    const out = render(t, 2)
    expect(frequency(out, 0.2, 2)).toBeCloseTo(440, 0)
    for (const rms of windows(out, 0.2, 2))
      expect(Math.abs(rms - 0.5 / Math.SQRT2)).toBeLessThan(0.02)
  })

  test('keeps the pitch when the tempo goes down, with an even level', () => {
    const t = deckWith(
      sine(440, 4),
      { type: 'keyLock', deck, on: true },
      { type: 'setRate', deck, rate: 0.84 },
      play
    )
    const out = render(t, 2)
    expect(frequency(out, 0.2, 2)).toBeCloseTo(440, 0)
    // Splices land in phase, so there are no dips where heads cross over.
    for (const rms of windows(out, 0.2, 2))
      expect(Math.abs(rms - 0.5 / Math.SQRT2)).toBeLessThan(0.02)
  })

  test('at rate 1 it changes nothing', () => {
    const track = sine(440, 2)
    const plain = render(deckWith(track, play), 1)
    const locked = render(deckWith(track, { type: 'keyLock', deck, on: true }, play), 1)
    for (let i = 0; i < plain.length; i++) expect(Math.abs(locked[i] - plain[i])).toBeLessThan(1e-5)
  })

  test('the tempo is kept: the track ends when it should', () => {
    const t = deckWith(
      sine(440, 2, 1),
      { type: 'keyLock', deck, on: true },
      { type: 'setRate', deck, rate: 1.1 },
      play
    )
    // Within one splice (60 ms) of where the deck itself reaches the end of the sound.
    expect(silentFrom(render(t, 2.5), 0.5)).toBeCloseTo(2 / 1.1, 1)
  })

  test('scratching still moves the track with key lock on', () => {
    const t = deckWith(sine(440, 4), { type: 'keyLock', deck, on: true }, play)
    render(t, 0.5)
    t.apply({ type: 'scratchStart', deck })
    t.apply({ type: 'scratchMove', deck, seconds: -0.25 })
    render(t, 0.05)
    expect(t.state().positionSec).toBeCloseTo(0.25, 2)
    t.apply({ type: 'scratchEnd', deck })
    render(t, 0.1)
    expect(t.state().positionSec).toBeGreaterThan(0.25)
  })

  test('loops and hot cues keep working with key lock on', () => {
    const t = deckWith(sine(440, 4), { type: 'keyLock', deck, on: true }, play)
    t.apply({ type: 'loop', deck, startSec: 0.5, endSec: 1 })
    render(t, 1.6)
    const pos = t.state().positionSec
    expect(pos).toBeGreaterThanOrEqual(0.5)
    expect(pos).toBeLessThan(1)
    t.apply({ type: 'loopOff', deck })
    t.apply({ type: 'hotCue', deck, seconds: 3 })
    const out = render(t, 0.2)
    expect(t.state().positionSec).toBeCloseTo(3.2, 2)
    expect(frequency(out, 0.05, 0.2)).toBeCloseTo(440, 0)
  })
})

describe('key shift', () => {
  test('+12 doubles the pitch and keeps the tempo', () => {
    const t = deckWith(sine(440, 2, 1), { type: 'keyShift', deck, semitones: 12 }, play)
    const out = render(t, 2.5)
    expect(frequency(out, 0.2, 1.8)).toBeCloseTo(880, 0)
    expect(silentFrom(out, 0.5)).toBeCloseTo(2, 1)
    expect(t.state().keyShift).toBe(12)
  })

  test('-3 lowers it by three semitones', () => {
    const t = deckWith(sine(440, 3), { type: 'keyShift', deck, semitones: -3 }, play)
    expect(frequency(render(t, 2), 0.2, 2)).toBeCloseTo(440 * Math.pow(2, -3 / 12), 0)
  })

  test('without key lock the shift goes on top of the rate', () => {
    const t = deckWith(
      sine(440, 4),
      { type: 'keyShift', deck, semitones: 2 },
      { type: 'setRate', deck, rate: 1.05 },
      play
    )
    expect(frequency(render(t, 2), 0.2, 2)).toBeCloseTo(440 * 1.05 * Math.pow(2, 2 / 12), 0)
    expect(t.state().positionSec).toBeGreaterThan(2.09)
  })

  test('is clamped to an octave either way and rounded', () => {
    const t = deckWith(sine(440, 1), { type: 'keyShift', deck, semitones: 20 })
    expect(t.state().keyShift).toBe(12)
    t.apply({ type: 'keyShift', deck, semitones: -2.6 })
    expect(t.state().keyShift).toBe(-3)
  })
})
