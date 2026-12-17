// Where bars and 16-beat phrases start, found by the analysis itself.
import { describe, expect, test } from 'vitest'
import { barStart, findBeatGrid, shiftGrid } from '../../src/audio/beatgrid'

const SR = 22050
const BPM = 128
const BEAT = 60 / BPM

interface Made {
  /** Time of the first kick. Silence before it. */
  first: number
  /** A crash on every beat that is this many beats into a bar, counted from the first kick. */
  crashOn?: number
  /** A bass line that plays 16 beats, then rests 16, starting this many beats after the first kick. */
  bassFrom?: number
}

function make({ first, crashOn, bassFrom }: Made, seconds = 70): Float32Array {
  const out = new Float32Array(SR * seconds)
  let seed = 7
  const noise = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  for (let i = 0; i < out.length; i++) out[i] = noise() * 0.005
  for (let b = 0; first + b * BEAT < seconds; b++) {
    const t = first + b * BEAT
    const k = Math.round(t * SR)
    for (let i = 0; i < SR * 0.15 && k + i < out.length; i++)
      out[k + i] += 0.8 * Math.exp(-i / (SR * 0.05)) * Math.sin((2 * Math.PI * 60 * i) / SR + 0.5)
    const h = Math.round((t + BEAT / 2) * SR)
    for (let i = 0; i < SR * 0.03 && h + i < out.length; i++)
      out[h + i] += 0.2 * Math.exp(-i / (SR * 0.008)) * noise()
    if (crashOn !== undefined && (b - crashOn) % 4 === 0 && b >= crashOn) {
      for (let i = 0; i < SR * 0.4 && k + i < out.length; i++)
        out[k + i] += 0.35 * Math.exp(-i / (SR * 0.15)) * noise()
    }
    if (bassFrom !== undefined && b >= bassFrom && Math.floor((b - bassFrom) / 16) % 2 === 0) {
      for (let i = Math.round(SR * 0.1); i < SR * BEAT && k + i < out.length; i++)
        out[k + i] += 0.3 * Math.sin((2 * Math.PI * 45 * i) / SR)
    }
  }
  return out
}

/** Where the found bar start falls, in beats after the first kick, counted in a phrase of 16. */
function phraseBeat(made: Made): number {
  const grid = findBeatGrid([make(made)], SR)
  expect(grid).not.toBeNull()
  const beats = Math.round((barStart(grid!) - made.first) / BEAT)
  return ((beats % 16) + 16) % 16
}

describe('bars found by the analysis', () => {
  test('with nothing else to go on, bars start at the first kick after the silence', () => {
    expect(phraseBeat({ first: 4.0 })).toBe(0)
  })

  test('bars start where the crashes are, even if the first kick is not on one', () => {
    expect(phraseBeat({ first: 1.0, crashOn: 2 }) % 4).toBe(2)
  })

  test('phrases start where the bass comes in and drops out', () => {
    expect(phraseBeat({ first: 1.0, crashOn: 2, bassFrom: 6 })).toBe(6)
  })
})

describe('moving the grid', () => {
  const grid = { bpm: 120, firstBeatSec: 0.1, firstBarSec: 2.1 }

  test('one beat moves the bar start and keeps the beats where they were', () => {
    const moved = shiftGrid(grid, 1)
    expect(barStart(moved)).toBeCloseTo(2.6, 9)
    expect(moved.firstBeatSec).toBeCloseTo(0.1, 9)
  })

  test('half a beat moves the beats too', () => {
    const moved = shiftGrid(grid, -0.5)
    expect(barStart(moved)).toBeCloseTo(1.85, 9)
    expect(moved.firstBeatSec).toBeCloseTo(0.35, 9)
  })

  test('a grid without a bar start counts bars from its first beat', () => {
    expect(barStart(shiftGrid({ bpm: 120, firstBeatSec: 0.1 }, 1))).toBeCloseTo(0.6, 9)
  })
})
