// Beat Sync checked by ear, so to speak: the real sound engine plays two click
// tracks, one in each ear, and the clicks that come out are timed.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { BLOCK_FRAMES, EngineCore } from '../../src/audio/core/engine-core'
import { MixerState } from '../../src/controller/mixer'
import { Performance } from '../../src/controller/performance'
import type { DeckId } from '../../src/shared/types'

const SR = 44100
const none = Array<null>(8).fill(null)

let now: number
let core: EngineCore
let perf: Performance
let frame: number
let clicks: [number[], number[]]

/** A short click on every beat, only in this deck's ear. */
function clickTrack(deck: DeckId, bpm: number, first: number, seconds = 200): Float32Array[] {
  const on = new Float32Array(SR * seconds)
  for (let t = first; t < seconds - 0.01; t += 60 / bpm)
    on.fill(0.8, Math.round(t * SR), Math.round(t * SR) + 60)
  const off = new Float32Array(on.length)
  return deck === 0 ? [on, off] : [off, on]
}
function load(deck: DeckId, bpm: number, first: number): void {
  core.apply({ type: 'load', deck, channels: clickTrack(deck, bpm, first), sampleRate: SR })
  perf.trackLoaded(deck, { bpm, firstBeatSec: first }, none)
}
/** Plays on, reporting to the page about 60 times a second, as the app does. */
function run(seconds: number): void {
  const out = Array.from({ length: 4 }, () => new Float32Array(BLOCK_FRAMES))
  const until = frame + seconds * SR
  while (frame < until) {
    core.render(out)
    for (const ear of [0, 1]) {
      for (let i = 0; i < BLOCK_FRAMES; i++) {
        const at = (frame + i) / SR
        if (Math.abs(out[ear][i]) > 0.1 && at - (clicks[ear].at(-1) ?? -1) > 0.15)
          clicks[ear].push(at)
      }
    }
    frame += BLOCK_FRAMES
    if ((frame / BLOCK_FRAMES) % 6 === 0) {
      now = (frame / SR) * 1000
      perf.onState(core.state())
    }
  }
}
/** The furthest any deck B click lands from a deck A click over the next few seconds, in ms. */
function apartMs(seconds = 4): number {
  clicks = [[], []]
  run(seconds)
  const [a, b] = clicks
  expect(b.length).toBeGreaterThan(seconds * 0.8)
  const inner = b.filter((t) => t > a[0] - 0.05 && t < (a.at(-1) ?? 0) + 0.05)
  return Math.max(...inner.map((t) => Math.min(...a.map((u) => Math.abs(u - t))))) * 1000
}

beforeEach(() => {
  now = 0
  frame = 0
  clicks = [[], []]
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  core = new EngineCore(SR)
  const mixer = new MixerState(null)
  perf = new Performance((cmd) => core.apply(cmd), mixer)
  mixer.onChange = (positions) => {
    core.apply({ type: 'mixer', positions })
    perf.mixerChanged()
  }
  mixer.onChange(mixer.positions)
  load(0, 124, 0.21)
  load(1, 128, 0.05)
  core.apply({ type: 'play', deck: 0 })
  run(3.3)
  core.apply({ type: 'play', deck: 1 })
  run(1.17)
})
afterEach(() => void vi.restoreAllMocks())

describe('what comes out of the speakers with Beat Sync on', () => {
  test('without sync the clicks are apart (so this test can fail)', () => {
    expect(apartMs()).toBeGreaterThan(50)
  })

  test('they land together, and still do two minutes later', () => {
    perf.toggleSync(1)
    run(0.5)
    expect(apartMs()).toBeLessThan(2)
    run(100)
    expect(apartMs()).toBeLessThan(2)
  })

  test.each([0, 1] as DeckId[])('after a hot cue off the beat on deck %d', (deck) => {
    perf.toggleSync(1)
    run(1)
    core.apply({ type: 'hotCue', deck, seconds: 33.333 })
    run(0.5)
    expect(apartMs()).toBeLessThan(2)
  })

  test.each([0, 1] as DeckId[])('after scratching deck %d', (deck) => {
    perf.toggleSync(1)
    run(1)
    core.apply({ type: 'scratchStart', deck })
    for (const seconds of [0.1, -0.23, 0.31]) {
      core.apply({ type: 'scratchMove', deck, seconds })
      run(0.1)
    }
    core.apply({ type: 'scratchEnd', deck })
    run(0.5)
    expect(apartMs()).toBeLessThan(2)
  })

  test('a small offset left by scratching is corrected on release', () => {
    perf.toggleSync(1)
    run(1)
    core.apply({ type: 'scratchStart', deck: 1 })
    run(60 / 124 + 0.03)
    core.apply({ type: 'scratchEnd', deck: 1 })
    run(0.5)
    expect(apartMs()).toBeLessThan(2)
  })

  test.each([0, 1] as DeckId[])('after stopping and starting deck %d', (deck) => {
    perf.toggleSync(1)
    run(1)
    core.apply({ type: 'pause', deck })
    run(0.73)
    core.apply({ type: 'play', deck })
    run(0.5)
    expect(apartMs()).toBeLessThan(2)
  })

  test('after a quarter-beat loop, and during a four-beat one', () => {
    perf.toggleSync(1)
    run(1)
    perf.pad(1, 'beatloop', 0, true)
    run(1.37)
    perf.pad(1, 'beatloop', 0, true)
    run(0.5)
    expect(apartMs()).toBeLessThan(2)
    perf.loopToggle(1)
    run(0.5)
    expect(core.state()[1].looping).toBe(true)
    expect(apartMs()).toBeLessThan(2)
  })

  test('when deck A changes tempo', () => {
    perf.toggleSync(1)
    run(0.5)
    for (let f = 0.5; f < 0.9; f += 0.02) {
      perf.tempo(0, f)
      run(0.02)
    }
    run(0.5)
    expect(core.state()[0].rate).toBeGreaterThan(1.07)
    expect(apartMs()).toBeLessThan(3)
  })

  test('a deliberate nudge is kept, even through a hot cue', () => {
    perf.toggleSync(1)
    run(1)
    core.apply({ type: 'nudge', deck: 1, bend: 0.1 })
    run(0.3)
    core.apply({ type: 'nudge', deck: 1, bend: 0 })
    run(0.2)
    const nudged = apartMs()
    expect(nudged).toBeGreaterThan(20)
    core.apply({ type: 'hotCue', deck: 1, seconds: 50.1 })
    run(0.5)
    expect(Math.abs(apartMs() - nudged)).toBeLessThan(3)
  })

  test('a new track dropped in on a synced deck starts in time', () => {
    perf.toggleSync(1)
    core.apply({ type: 'pause', deck: 1 })
    run(0.5)
    load(1, 131.5, 0.33)
    core.apply({ type: 'play', deck: 1 })
    run(0.5)
    expect(apartMs()).toBeLessThan(2)
  })

  test('half and double tempo', () => {
    core.apply({ type: 'pause', deck: 1 })
    run(0.1)
    load(1, 63, 0.4)
    perf.toggleSync(1)
    core.apply({ type: 'play', deck: 1 })
    run(0.5)
    expect(apartMs(6)).toBeLessThan(2)
  })
})

describe('both decks synced, with a master', () => {
  test('the first deck to play is master, and syncing it too keeps both lit', () => {
    expect(perf.master).toBe(0)
    perf.toggleSync(1)
    perf.toggleSync(0)
    expect(perf.decks.map((d) => d.synced)).toEqual([true, true])
    expect(perf.master).toBe(0)
    run(0.5)
    expect(apartMs()).toBeLessThan(2)
  })

  test("the master's fader still sets the tempo, and the other follows", () => {
    perf.toggleSync(1)
    perf.toggleSync(0)
    perf.tempo(0, 0.5)
    perf.tempo(0, 0.4)
    expect(perf.bpm(0)).not.toBeCloseTo(124, 1)
    expect(perf.bpm(1)).toBeCloseTo(perf.bpm(0) ?? 0, 6)
    // The follower's fader does nothing while it follows.
    const was = perf.bpm(1)
    perf.tempo(1, 0.9)
    expect(perf.bpm(1)).toBe(was)
    run(0.5)
    expect(apartMs()).toBeLessThan(2)
  })

  test("Master moves the lead: the synced deck takes the new master's tempo", () => {
    // Deck A is master and synced; B plays at its own 128.
    perf.toggleSync(0)
    perf.setMaster(1)
    expect(perf.master).toBe(1)
    expect(perf.bpm(0)).toBeCloseTo(128, 6)
    run(0.5)
    expect(apartMs()).toBeLessThan(2)
  })

  test('a new track on a master that has stopped follows the deck still playing', () => {
    perf.toggleSync(1)
    core.apply({ type: 'pause', deck: 0 })
    run(0.2)
    expect(perf.master).toBe(0)
    load(0, 120, 0.1)
    expect(perf.master).toBe(1)
    perf.toggleSync(0)
    expect(perf.decks.map((d) => d.synced)).toEqual([true, true])
    expect(perf.bpm(0)).toBeCloseTo(perf.bpm(1) ?? 0, 6)
  })

  test('turning sync off on the follower gives its fader back', () => {
    perf.toggleSync(1)
    perf.toggleSync(1)
    expect(perf.decks[1].synced).toBe(false)
    // As before: the fader takes over once it is moved across the tempo in use.
    perf.tempo(1, 0.5)
    expect(perf.bpm(1)).toBeCloseTo(124, 6)
    perf.tempo(1, 0)
    perf.tempo(1, 1)
    perf.tempo(1, 0.5)
    expect(perf.bpm(1)).toBeCloseTo(128, 6)
  })
})

describe('moving the beat grid half a beat', () => {
  test('a synced deck follows the moved grid at once, and moving it back undoes it', () => {
    perf.toggleSync(1)
    run(1)
    expect(apartMs()).toBeLessThan(2)
    // Deck B's grid now says its beats fall between its clicks, so its clicks land between A's.
    perf.shiftGrid(1, 0.5)
    run(0.5)
    const halfBeatMs = (60 / 124 / 2) * 1000
    expect(Math.abs(apartMs() - halfBeatMs)).toBeLessThan(3)
    perf.shiftGrid(1, 0.5)
    run(0.5)
    expect(apartMs()).toBeLessThan(2)
  })

  test("moving the master's grid moves the follower with it", () => {
    perf.toggleSync(1)
    run(1)
    const moved: number[] = []
    perf.onGridShifted = (_deck, _grid, beats) => moved.push(beats)
    perf.shiftGrid(0, -0.5)
    run(0.5)
    expect(moved).toEqual([-0.5])
    expect(Math.abs(apartMs() - (60 / 124 / 2) * 1000)).toBeLessThan(3)
  })
})

test('says why when sync cannot work', () => {
  const why: unknown[] = []
  perf.onSyncProblem = (deck, problem) => why.push([deck, problem])
  perf.trackLoaded(1, null, none)
  perf.toggleSync(1)
  perf.toggleSync(0)
  expect(why).toEqual([
    [1, 'no-beat'],
    [0, 'other-no-beat']
  ])
  expect(perf.decks.some((d) => d.synced)).toBe(false)
})
