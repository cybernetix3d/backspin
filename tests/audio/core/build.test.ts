import { describe, expect, test } from 'vitest'
import { DeckBuild } from '../../../src/audio/core/build'
import { DeckEffects } from '../../../src/audio/core/effects'
import { BUILD_PADS, type BuildKind, type BuildRecipe } from '../../../src/shared/build'

const SR = 48000
const N = 128
/** 2.5 ms at 48 kHz. */
const CUT = 120

const tone = (i: number): number => 0.5 * Math.sin((2 * Math.PI * 440 * i) / SR)
const pad = (kind: BuildKind, bars = 8): BuildRecipe =>
  BUILD_PADS.find((p) => p.kind === kind && p.bars === bars)!
const build = (
  recipe: BuildRecipe,
  startSec: number,
  dropSec: number
): Parameters<DeckBuild['start']>[0] => ({
  type: 'build',
  deck: 0,
  recipe,
  startSec,
  dropSec,
  grid: { firstBeatSec: 0, bpm: 120 }
})

interface Played {
  out: Float32Array
  dry: Float32Array
  /** The track position of every sample, worked out the same way the build does. */
  pos: Float64Array
  /** Blocks in which `run` returned true. */
  fired: number[]
  endSec: number
}

/**
 * Plays blocks of a tone (or `input(positionSec)`) through the build, the deck moving
 * `speed(positionSec)` track seconds per second, until the position reaches `untilSec`.
 */
function play(
  b: DeckBuild,
  fromSec: number,
  untilSec: number,
  speed: (sec: number) => number = () => 1,
  input?: (sec: number) => number
): Played {
  const out: number[] = []
  const dry: number[] = []
  const pos: number[] = []
  const fired: number[] = []
  let at = fromSec
  for (let k = 0; at < untilSec; k++) {
    const from = at
    const to = at + (speed(at) * N) / SR
    const l = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      const p = from + ((to - from) * i) / N
      l[i] = input ? input(p) : tone(out.length + i)
      pos.push(p)
    }
    const r = l.slice()
    dry.push(...l)
    if (b.run(l, r, from, to)) fired.push(k)
    out.push(...l)
    at = to
  }
  return {
    out: Float32Array.from(out),
    dry: Float32Array.from(dry),
    pos: Float64Array.from(pos),
    fired,
    endSec: at
  }
}

const firstAtOrAfter = (pos: Float64Array, sec: number): number => pos.findIndex((p) => p >= sec)

/** Runs `blocks` blocks with the deck standing still at `sec`, each sample `input()`. */
function hold(
  b: DeckBuild,
  sec: number,
  blocks: number,
  input: () => number = () => 0
): { out: Float32Array; dry: Float32Array } {
  const out = new Float32Array(blocks * N)
  const dry = new Float32Array(blocks * N)
  for (let k = 0; k < blocks; k++) {
    const l = new Float32Array(N).map(() => input())
    const r = l.slice()
    dry.set(l, k * N)
    b.run(l, r, sec, sec)
    out.set(l, k * N)
  }
  return { out, dry }
}

/** A tone that carries on from one call of `play` to the next, as the deck's sound would. */
const steadyTone = (): (() => number) => {
  let i = 0
  return () => tone(i++)
}

/** The biggest step from one sample to the next. */
const jumpiest = (...parts: Float32Array[]): number => {
  let most = 0
  let was: number | null = null
  for (const part of parts) {
    for (const v of part) {
      if (was !== null) most = Math.max(most, Math.abs(v - was))
      was = v
    }
  }
  return most
}

const most = (out: Float32Array, dry: Float32Array, from = 0, to = out.length): number => {
  let m = 0
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(out[i] - dry[i]))
  return m
}

/** Checks the drop cut lands on sample `d`: still sounding just before it, fading for 2.5 ms, then dry exactly. */
function expectCutAt(p: Played, d: number): void {
  expect(d).toBeGreaterThan(0)
  expect(p.fired).toEqual([Math.floor(d / N)])
  expect(Math.abs(p.out[d - 1] - p.dry[d - 1])).toBeGreaterThan(1e-3)
  expect(p.out[d + CUT - 1]).not.toBe(p.dry[d + CUT - 1])
  for (let i = d + CUT; i < p.out.length; i++) expect(p.out[i]).toBe(p.dry[i])
}

describe('DeckBuild', () => {
  test('silent and untouched before the start', () => {
    const b = new DeckBuild(SR)
    b.start(build(pad('wash'), 10, 26))
    const p = play(b, 0, 9)
    for (let i = 0; i < p.out.length; i++) expect(p.out[i]).toBe(p.dry[i])
    expect(b.active).toBe(true)
  })

  test('cuts on the exact drop sample', () => {
    const drop = 26.0012345
    const b = new DeckBuild(SR)
    b.start(build(pad('build'), drop - 16, drop))
    const p = play(b, 20, 27)
    expectCutAt(p, firstAtOrAfter(p.pos, drop))
    expect(b.active).toBe(false)
  })

  test('stays in time when the speed changes', () => {
    const drop = 26.0012345
    const b = new DeckBuild(SR)
    b.start(build(pad('build'), drop - 16, drop))
    const p = play(b, 20, 27, (sec) => (sec < 22 ? 1 : sec < 24 ? 1.06 : 0.97))
    const d = firstAtOrAfter(p.pos, drop)
    expect(p.pos[d - 1]).toBeLessThan(drop)
    expectCutAt(p, d)
  })

  test('joins part-way', () => {
    const b = new DeckBuild(SR)
    b.start(build(pad('build'), 0, 16))
    const p = play(b, 12, 12 + N / SR)
    const most = p.out.reduce((m, v, i) => Math.max(m, Math.abs(v - p.dry[i])), 0)
    expect(most).toBeGreaterThan(0.01)
  })

  test('a jump past the drop cuts the build but does not report the drop', () => {
    const b = new DeckBuild(SR)
    b.start(build(pad('build'), 10, 26))
    const before = play(b, 19, 20)
    const l = new Float32Array(N).map((_, i) => tone(i))
    // Within one block, and between blocks (as a hot cue does).
    expect(b.run(l, l.slice(), before.endSec, 40)).toBe(false)
    expect(b.active).toBe(false)
    const again = new DeckBuild(SR)
    again.start(build(pad('build'), 10, 26))
    play(again, 19, 20)
    expect(again.run(l, l.slice(), 40, 40 + N / SR)).toBe(false)
    expect(again.active).toBe(false)
  })

  test('a jump past the drop before the build was heard makes no sound', () => {
    const b = new DeckBuild(SR)
    b.start(build(pad('build'), 10, 26))
    play(b, 5, 6)
    const p = play(b, 40, 41)
    expect(p.fired).toEqual([])
    for (let i = 0; i < p.out.length; i++) expect(p.out[i]).toBe(p.dry[i])
    expect(b.active).toBe(false)
  })

  test('a paused riser goes quiet, and hisses again when play resumes', () => {
    const b = new DeckBuild(SR)
    b.start(build(pad('riser'), 10, 26))
    play(b, 18, 20)
    // A still deck gives silence.
    const still = hold(b, 20, Math.ceil((0.1 * SR) / N))
    expect(most(still.out, still.dry, 0, N)).toBeGreaterThan(0.01)
    expect(most(still.out, still.dry, Math.ceil(0.03 * SR))).toBeLessThan(1e-3)
    const p = play(
      b,
      20,
      20.1,
      () => 1,
      () => 0
    )
    expect(most(p.out, p.dry, Math.ceil(0.03 * SR))).toBeGreaterThan(0.01)
  })

  test('a soft off while paused backs away over a beat of real time', () => {
    const b = new DeckBuild(SR)
    b.start(build(pad('build', 16), 0, 32))
    play(b, 8, 10)
    b.off(true)
    // At 120 BPM a beat is half a second.
    const still = hold(b, 10, Math.ceil((0.5 * SR) / N) + 1, () => 0.3)
    const settled = Math.ceil((0.5 * SR) / N) * N
    expect(most(still.out, still.dry, 0, N)).toBeGreaterThan(0.01)
    for (let i = settled; i < still.out.length; i++) expect(still.out[i]).toBe(still.dry[i])
  })

  test('the echo keeps its time while the deck is paused', () => {
    const echo: BuildRecipe = {
      kind: 'build',
      bars: 8,
      lanes: { echo: [[0, 1]], echoBeats: [[0, 1]] }
    }
    const b = new DeckBuild(SR)
    b.start(build(echo, 10, 26))
    let hit = false
    // One click 0.1 s before the pause, then silence.
    const click = (sec: number): number => {
      if (hit || sec < 11.9) return 0
      hit = true
      return 1
    }
    play(b, 11, 12, () => 1, click)
    const still = hold(b, 12, Math.ceil((1.2 * SR) / N))
    // A beat (0.5 s) after the click.
    const at = Math.round(0.4 * SR)
    expect(most(still.out, still.dry, at - N, at + N)).toBeGreaterThan(0.5)
  })

  test('swapping pads while the build sounds fades the old one out', () => {
    const b = new DeckBuild(SR)
    const input = steadyTone()
    b.start(build(pad('build'), 10, 26))
    const before = play(b, 18, 22, () => 1, input)
    b.start(build(pad('roll'), 10, 26))
    const after = play(b, before.endSec, before.endSec + 0.05, () => 1, input)
    expect(jumpiest(before.out.slice(-N), after.out)).toBeLessThan(0.1)
    expect(b.active).toBe(true)
    expect(most(after.out, after.dry)).toBeGreaterThan(0.01)
  })

  test('a jump back before the start fades out, then waits and rises again', () => {
    const b = new DeckBuild(SR)
    const input = steadyTone()
    b.start(build(pad('build'), 10, 26))
    const before = play(b, 18, 22, () => 1, input)
    const back = play(b, 5, 9.9, () => 1, input)
    expect(jumpiest(before.out.slice(-N), back.out.slice(0, 4 * N))).toBeLessThan(0.1)
    for (let i = 2 * N; i < back.out.length; i++) expect(back.out[i]).toBe(back.dry[i])
    expect(b.active).toBe(true)
    const again = play(b, back.endSec, 14, () => 1, input)
    expect(most(again.out, again.dry)).toBeGreaterThan(0.01)
  })

  test('soft off backs away over a beat', () => {
    const b = new DeckBuild(SR)
    b.start(build(pad('build', 16), 0, 32))
    const before = play(b, 8, 10)
    b.off(true)
    const p = play(b, before.endSec, before.endSec + 1)
    const offAt = before.endSec
    const early = p.out
      .slice(0, SR / 20)
      .reduce((m, v, i) => Math.max(m, Math.abs(v - p.dry[i])), 0)
    expect(early).toBeGreaterThan(0.01)
    const settled = firstAtOrAfter(p.pos, offAt + 0.5) + N
    for (let i = settled; i < p.out.length; i++) expect(p.out[i]).toBe(p.dry[i])
    expect(b.active).toBe(false)
  })

  test('a roll repeats the last beat, ending on the grid line', () => {
    const roll: BuildRecipe = { kind: 'roll', bars: 8, lanes: { roll: [[0, 1]] } }
    const signal = (sec: number): number => 0.5 * Math.sin(2 * Math.PI * 3 * sec)
    const b = new DeckBuild(SR)
    b.start(build(roll, 10, 26))
    const p = play(b, 9, 11.2, () => 1, signal)
    // Rolled from 10 s on: position 10.7 plays what was at 9.7, 11.1 what was at 9.6.
    for (const sec of [10.2, 10.7, 11.1]) {
      const i = firstAtOrAfter(p.pos, sec)
      const heard = 9.5 + ((p.pos[i] - 10) % 0.5)
      expect(p.out[i]).toBeCloseTo(signal(heard), 3)
    }
  })
})

describe('DeckEffects.clearTails', () => {
  test('clearTails silences an echo (and a reverb)', () => {
    for (const kind of ['echo', 'reverb'] as const) {
      const fx = new DeckEffects(SR)
      fx.set({ kind, beats: 0.5, depth: 1, bpm: 120, firstBeatSec: 0 })
      for (let at = 0; at < SR; at += N) {
        const l = new Float32Array(N).map((_, i) => tone(at + i))
        fx.run(l, l.slice(), at / SR, 1)
      }
      fx.set({ kind: null, beats: 0.5, depth: 1, bpm: 120, firstBeatSec: 0 })
      fx.clearTails()
      for (let at = 0; at < SR; at += N) {
        const l = new Float32Array(N).map((_, i) => tone(SR + at + i))
        const dry = l.slice()
        fx.run(l, l.slice(), 1 + at / SR, 1)
        for (let i = 0; i < N; i++) if (at + i >= CUT) expect(l[i]).toBe(dry[i])
      }
    }
  })
})
