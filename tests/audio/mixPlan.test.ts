import { describe, expect, test } from 'vitest'
import { barStart, type BeatGrid } from '../../src/audio/beatgrid'
import { mixPoints, type MixPoints } from '../../src/audio/mixCues'
import { FADE_SEC, planMix, type MixTrack } from '../../src/audio/mixPlan'
import type { HotCue } from '../../src/shared/types'

/** A track with 32 bar blends at both ends, starting on its first bar. */
function track(bpm: number | null, over: Partial<MixPoints> = {}, durationSec = 300): MixTrack {
  const grid: BeatGrid | null =
    bpm === null ? null : { bpm, firstBeatSec: 0.2, firstBarSec: 0.2 + (60 / bpm) * 2 }
  const blend = bpm === null ? 60 : (128 * 60) / bpm
  const first = grid === null ? 0 : barStart(grid)
  const bars = bpm === null ? 1 : (16 * 60) / bpm
  const out = first + Math.floor((durationSec - blend - first) / bars) * bars
  return {
    grid,
    durationSec,
    points: { in: first, fullyIn: first + blend, out, fullyOut: out + blend, ...over }
  }
}
/** Where a place falls in its 16 beat phrase, from -8 to 8. */
const phase = (t: MixTrack, sec: number): number => {
  const beats = ((sec - barStart(t.grid!)) * t.grid!.bpm) / 60
  return beats - Math.round(beats / 16) * 16
}

describe('planning a mix', () => {
  test('starts on the mix out cue, phrase on phrase, for as long as the cues say', () => {
    const a = track(124)
    const b = track(126)
    const plan = planMix(a, b, 1, 10)
    expect(plan.matched).toBe(true)
    expect(plan.outAt).toBeCloseTo(a.points.out, 6)
    expect(plan.inAt).toBe(b.points.in)
    expect(plan.seconds).toBeCloseTo((128 * 60) / 124, 6)
  })

  test('a track that starts off its phrase still lines the phrases up', () => {
    const a = track(120)
    const b = track(120)
    for (const beats of [1, 2.5, 13]) {
      b.points = { ...b.points, in: barStart(b.grid!) + beats * 0.5 }
      const plan = planMix(a, b, 1, 10)
      expect(phase(a, plan.outAt)).toBeCloseTo(phase(b, plan.inAt), 6)
      expect(Math.abs(plan.outAt - a.points.out)).toBeLessThanOrEqual(8 * 0.5 + 1e-6)
    }
  })

  test('counts the tempo the playing deck is at, and half and double time', () => {
    expect(planMix(track(128), track(140), 1, 10).matched).toBe(true)
    expect(planMix(track(128), track(145), 1, 10).matched).toBe(false)
    expect(planMix(track(128), track(145), 1.05, 10).matched).toBe(true)
    const half = planMix(track(172), track(87), 1, 10)
    expect(half.matched).toBe(true)
    // One beat at 172 is half a beat at 87.
    expect(half.beatSec).toBeCloseTo(30 / 87, 6)
    expect(planMix(track(87), track(172), 1, 10).beatSec).toBeCloseTo(120 / 172, 6)
  })

  test('without beats, or too far apart, it is a short fade at the end', () => {
    for (const [a, b] of [
      [track(null), track(124)],
      [track(124), track(null)],
      [track(90), track(128)]
    ]) {
      const plan = planMix(a, b, 1, 10)
      expect(plan).toMatchObject({ matched: false, seconds: FADE_SEC, inAt: b.points.in })
      expect(plan.outAt).toBeCloseTo(a.points.fullyOut - FADE_SEC, 6)
    }
  })

  test('late, it uses the next phrase, then the next bar, then a fade, and never the past', () => {
    const a = track(120)
    const b = track(120)
    const end = a.points.fullyOut
    const late = planMix(a, b, 1, a.points.out + 3)
    expect(late.outAt).toBeCloseTo(a.points.out + 8, 6)
    expect(late.seconds).toBeCloseTo(56, 6)
    const bars = planMix(a, b, 1, end - 7)
    expect(bars).toMatchObject({ matched: true })
    expect(bars.outAt).toBeCloseTo(end - 6, 6)
    expect(bars.seconds).toBeCloseTo(6, 6)
    expect(planMix(a, b, 1, end - 3)).toMatchObject({ matched: false })
    for (let now = 0; now < a.durationSec; now += 0.37) {
      const plan = planMix(a, b, 1, now)
      expect(plan.outAt).toBeGreaterThanOrEqual(now)
      expect(plan.seconds).toBeGreaterThan(0)
    }
  })

  test('a cue off the phrase moves to the phrase before when the one after leaves no room', () => {
    const a = track(120)
    const line = a.points.out
    a.points = { ...a.points, out: line + 5, fullyOut: line + 13 }
    const plan = planMix(a, track(120), 1, 10)
    expect(plan.outAt).toBeCloseTo(line, 6)
    expect(plan.seconds).toBeCloseTo(12, 6)
  })

  test('a short next track gets a short blend', () => {
    const b = track(120, {}, 40)
    b.points = { in: 1.2, fullyIn: 9.2, out: 25.2, fullyOut: 39.2 }
    expect(planMix(track(120), b, 1, 10).seconds).toBeCloseTo(8, 6)
    const jingle = track(null, { in: 0, fullyIn: 1, out: 3, fullyOut: 4 }, 4)
    expect(planMix(track(120), jingle, 1, 10).seconds).toBeCloseTo(1, 6)
  })
})

describe('mix points', () => {
  const cue = (name: string, sec: number): HotCue => ({ name, sec, color: null })
  const proposed = [
    cue('Mix in', 1),
    cue('Fully in', 60),
    cue('Mix out', 200),
    cue('Fully out', 260)
  ]

  test("the track's own cues win, wherever they are, when they are in order", () => {
    const own = [cue('Vocal', 30), null, cue('Mix out', 180)]
    expect(mixPoints(proposed, own, 270)).toEqual({ in: 1, fullyIn: 60, out: 180, fullyOut: 260 })
    expect(mixPoints(proposed, [cue('Mix out', 265)], 270).out).toBe(200)
  })

  test('with nothing to go on, there are still points inside the track', () => {
    expect(mixPoints([], [], 90)).toEqual({ in: 0, fullyIn: 30, out: 60, fullyOut: 90 })
  })
})
