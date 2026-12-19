import { describe, expect, test } from 'vitest'
import { DeckTransport } from '../../../src/audio/core/transport'
import type { DeckId } from '../../../src/shared/types'

const SR = 44100
const BLOCK = 128
const deck: DeckId = 0

/** One second where sample i has value i / 44100, so a sample's value is its time. */
function ramp(rate = SR): Float32Array {
  const a = new Float32Array(rate)
  for (let i = 0; i < rate; i++) a[i] = i / rate
  return a
}

function loaded(sourceRate = SR): DeckTransport {
  const t = new DeckTransport(SR)
  expect(t.load([ramp(sourceRate)], sourceRate)).toBe(true)
  return t
}

function run(t: DeckTransport, blocks: number): { l: Float32Array; r: Float32Array } {
  const l = new Float32Array(BLOCK)
  const r = new Float32Array(BLOCK)
  for (let i = 0; i < blocks; i++) t.process(l, r)
  return { l, r }
}

describe('DeckTransport', () => {
  test('only natural playback sets the end flag, and a queued load starts from zero', () => {
    const t = loaded()
    t.apply({type:'cueDown',deck})
    run(t,350)
    expect(t.state().ended).toBe(false)
    t.apply({type:'seek',deck,seconds:0.99})
    t.apply({type:'play',deck})
    t.apply({type:'pause',deck})
    run(t,10)
    expect(t.state().ended).toBe(false)
    t.apply({type:'play',deck})
    run(t,10)
    expect(t.state().ended).toBe(true)
    expect(t.load([ramp()],SR,true)).toBe(true)
    expect(t.state()).toMatchObject({playing:true,ended:false,positionSec:0})
    expect(t.load([ramp()],SR,true)).toBe(false)
    t.apply({type:'seek',deck,seconds:1})
    run(t,1)
    expect(t.state().ended).toBe(false)
  })

  test('plays at rate 1', () => {
    const t = loaded()
    t.apply({ type: 'play', deck })
    run(t, 1)
    expect(t.state().positionSec).toBeCloseTo(BLOCK / SR, 9)
    // The 5 ms start ramp is over after 4 blocks; from then on output is exact.
    run(t, 3)
    const { l, r } = run(t, 1)
    for (let i = 0; i < BLOCK; i++) {
      expect(Math.abs(l[i] - (4 * BLOCK + i) / SR)).toBeLessThan(1e-6)
      expect(r[i]).toBe(l[i]) // mono source plays on both channels
    }
  })

  test('rate 2 advances twice as fast', () => {
    const t = loaded()
    t.apply({ type: 'setRate', deck, rate: 2 })
    t.apply({ type: 'play', deck })
    run(t, 1)
    expect(t.state().positionSec).toBeCloseTo((2 * BLOCK) / SR, 9)
  })

  test('negative effective rate plays backwards', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.5 })
    t.apply({ type: 'setRate', deck, rate: 1 })
    t.apply({ type: 'nudge', deck, bend: -2 })
    t.apply({ type: 'play', deck })
    run(t, 4)
    expect(t.state().positionSec).toBeCloseTo(0.5 - (4 * BLOCK) / SR, 9)
  })

  test('never goes below zero', () => {
    const t = loaded()
    t.apply({ type: 'nudge', deck, bend: -3 })
    t.apply({ type: 'play', deck })
    run(t, 10)
    expect(t.state().positionSec).toBe(0)
  })

  test('pauses at end', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.999 })
    t.apply({ type: 'play', deck })
    run(t, 100)
    const s = t.state()
    expect(s.playing).toBe(false)
    expect(s.positionSec).toBe(s.durationSec)
    expect(s.durationSec).toBe(1)
  })

  test.each([
    [0.05, -0.15, 0.4],
    [0.95, 0.15, 0.6]
  ])('sync selects an adjacent beat inside the track at %d', (position, seconds, target) => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: position })
    t.apply({ type: 'play', deck })
    t.apply({ type: 'shift', deck, seconds, syncBeatSec: 0.5 })
    expect(t.positionSec).toBeCloseTo(target, 9)
    expect(t.state().playing).toBe(true)
  })

  test('a sync correction arriving after a loop wraps stays inside the loop', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.795 })
    t.apply({ type: 'loop', deck, startSec: 0.2, endSec: 0.8 })
    t.apply({ type: 'play', deck })
    run(t, 3)
    const before = t.positionSec
    expect(before).toBeLessThan(0.21)
    t.apply({ type: 'shift', deck, seconds: -0.05, syncBeatSec: 0.3 })
    expect(t.positionSec).toBeCloseTo(before + 0.25, 9)
    expect(t.state().looping).toBe(true)
    // An intentional beat jump is free to leave the loop.
    t.apply({ type: 'shift', deck, seconds: 0.4 })
    expect(t.state().looping).toBe(false)
  })

  test('a delayed auto correction leaves a stopped deck or a short loop alone', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.6 })
    const correction = { type: 'shift', deck, seconds: 0.1, syncBeatSec: 0.5 } as const
    t.apply(correction)
    expect(t.positionSec).toBeCloseTo(0.6, 9)
    t.apply({ type: 'play', deck })
    t.apply({ type: 'loop', deck, startSec: 0.55, endSec: 0.65 })
    t.apply(correction)
    expect(t.positionSec).toBeCloseTo(0.6, 9)
    expect(t.state().looping).toBe(true)
  })

  test('silent when paused', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.5 })
    const { l, r } = run(t, 3)
    expect(l.every((v) => v === 0)).toBe(true)
    expect(r.every((v) => v === 0)).toBe(true)
  })

  test('silent and safe with nothing loaded', () => {
    const t = new DeckTransport(SR)
    t.apply({ type: 'play', deck })
    const { l } = run(t, 2)
    expect(l.every((v) => v === 0)).toBe(true)
    expect(t.state().loaded).toBe(false)
    expect(t.state().playing).toBe(false)
  })

  test('pausing fades out instead of cutting', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.5 })
    t.apply({ type: 'play', deck })
    run(t, 4)
    t.apply({ type: 'pause', deck })
    const { l } = run(t, 1)
    expect(l[0]).toBeGreaterThan(0.4) // still sounding on the first sample
    expect(l[1]).toBeLessThan(l[0]) // and falling
    const after = run(t, 4)
    expect(after.l.every((v) => v === 0)).toBe(true)
  })

  test('cue sets point when paused', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.3 })
    t.apply({ type: 'cueDown', deck })
    t.apply({ type: 'cueUp', deck })
    expect(t.state().cueSec).toBeCloseTo(0.3, 9)
    expect(t.state().playing).toBe(false)
    expect(t.state().positionSec).toBeCloseTo(0.3, 9)
  })

  test('cue returns and pauses when playing', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.3 })
    t.apply({ type: 'cueDown', deck })
    t.apply({ type: 'cueUp', deck })
    t.apply({ type: 'play', deck })
    run(t, 10)
    expect(t.state().positionSec).toBeGreaterThan(0.3)
    t.apply({ type: 'cueDown', deck })
    expect(t.state().positionSec).toBeCloseTo(0.3, 9)
    expect(t.state().playing).toBe(false)
    t.apply({ type: 'cueUp', deck })
    expect(t.state().positionSec).toBeCloseTo(0.3, 9)
    expect(t.state().playing).toBe(false)
  })

  test('cue hold previews then returns', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.3 })
    t.apply({ type: 'cueDown', deck })
    t.apply({ type: 'cueUp', deck })
    t.apply({ type: 'cueDown', deck }) // at the cue point, paused: preview while held
    const { l } = run(t, 10)
    expect(t.state().positionSec).toBeCloseTo(0.3 + (10 * BLOCK) / SR, 9)
    expect(l[BLOCK - 1]).toBeGreaterThan(0.3)
    t.apply({ type: 'cueUp', deck })
    expect(t.state().positionSec).toBeCloseTo(0.3, 9)
    expect(t.state().playing).toBe(false)
  })

  test('pressing play while holding cue keeps playing after cue is released', () => {
    const t = loaded()
    t.apply({ type: 'cueDown', deck }) // at cue point 0
    run(t, 2)
    t.apply({ type: 'play', deck })
    t.apply({ type: 'cueUp', deck })
    expect(t.state().playing).toBe(true)
    expect(t.state().positionSec).toBeCloseTo((2 * BLOCK) / SR, 9)
  })

  test('cue at the end of the track goes back to the cue point', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.3 })
    t.apply({ type: 'cueDown', deck })
    t.apply({ type: 'cueUp', deck })
    t.apply({ type: 'seek', deck, seconds: 0.999 })
    t.apply({ type: 'play', deck })
    run(t, 100) // runs off the end and stops
    t.apply({ type: 'cueDown', deck })
    t.apply({ type: 'cueUp', deck })
    expect(t.state().cueSec).toBeCloseTo(0.3, 9)
    expect(t.state().positionSec).toBeCloseTo(0.3, 9)
    t.apply({ type: 'play', deck })
    expect(t.state().playing).toBe(true)
  })

  test('two jumps in a row still fade out what was playing', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.5 })
    t.apply({ type: 'play', deck })
    run(t, 4)
    t.apply({ type: 'pause', deck })
    t.apply({ type: 'seek', deck, seconds: 0.1 })
    t.apply({ type: 'seek', deck, seconds: 0.2 })
    const { l } = run(t, 1)
    expect(l[0]).toBeGreaterThan(0.4) // the old sound fades, it is not cut
  })

  test('load is refused while playing', () => {
    const t = loaded()
    t.apply({ type: 'play', deck })
    run(t, 1)
    expect(t.load([new Float32Array(100)], SR)).toBe(false)
    expect(t.state().durationSec).toBe(1)
    t.apply({ type: 'pause', deck })
    expect(t.load([new Float32Array(SR * 2)], SR)).toBe(true)
    expect(t.state().durationSec).toBe(2)
    expect(t.state().positionSec).toBe(0)
  })

  test('scratch follows the platter and ignores rate', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.5 })
    t.apply({ type: 'setRate', deck, rate: 1.5 })
    t.apply({ type: 'play', deck })
    run(t, 1)
    const before = t.state().positionSec
    t.apply({ type: 'scratchStart', deck })
    t.apply({ type: 'scratchMove', deck, seconds: -0.1 })
    run(t, Math.ceil((0.05 * SR) / BLOCK))
    expect(Math.abs(t.state().positionSec - (before - 0.1))).toBeLessThan(0.001)
    expect(t.state().scratching).toBe(true)
    // Platter held still: nothing moves, nothing sounds.
    const still = run(t, 4)
    expect(Math.abs(t.state().positionSec - (before - 0.1))).toBeLessThan(0.001)
    expect(still.l.every((v) => v === 0)).toBe(true)
    t.apply({ type: 'scratchEnd', deck })
    const resumed = t.state().positionSec
    run(t, 2)
    expect(t.state().positionSec).toBeCloseTo(resumed + (1.5 * 2 * BLOCK) / SR, 9)
    expect(t.state().playing).toBe(true)
  })

  test('scratching a paused deck leaves it paused', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.5 })
    t.apply({ type: 'scratchStart', deck })
    t.apply({ type: 'scratchMove', deck, seconds: 0.05 })
    const { l } = run(t, 4)
    expect(l.some((v) => v !== 0)).toBe(true) // you hear the scratch
    run(t, 20)
    t.apply({ type: 'scratchEnd', deck })
    expect(Math.abs(t.state().positionSec - 0.55)).toBeLessThan(0.001)
    expect(t.state().playing).toBe(false)
  })

  test('resamples a track whose rate differs from the output', () => {
    const t = loaded(22050)
    t.apply({ type: 'play', deck })
    run(t, 1)
    expect(t.state().positionSec).toBeCloseTo(BLOCK / SR, 9)
    expect(t.state().durationSec).toBe(1)
  })

  test('stereo channels stay separate', () => {
    const t = new DeckTransport(SR)
    const left = new Float32Array(SR).fill(0.25)
    const right = new Float32Array(SR).fill(-0.5)
    t.load([left, right], SR)
    t.apply({ type: 'play', deck })
    run(t, 4)
    const { l, r } = run(t, 1)
    expect(l[10]).toBeCloseTo(0.25, 6)
    expect(r[10]).toBeCloseTo(-0.5, 6)
  })

  test('eject empties the deck', () => {
    const t = loaded()
    t.apply({ type: 'eject', deck })
    expect(t.state().loaded).toBe(false)
    expect(t.state().durationSec).toBe(0)
  })

  test('process allocates nothing', () => {
    const t = loaded()
    t.apply({ type: 'play', deck })
    const l = new Float32Array(BLOCK)
    const r = new Float32Array(BLOCK)
    const Real = globalThis.Float32Array
    let constructed = 0
    globalThis.Float32Array = new Proxy(Real, {
      construct(target, args) {
        constructed++
        return Reflect.construct(target, args)
      }
    })
    try {
      for (let i = 0; i < 1000; i++) {
        if (i === 300) t.apply({ type: 'seek', deck, seconds: 0.1 })
        if (i === 400) t.apply({ type: 'scratchStart', deck })
        if (i === 410) t.apply({ type: 'scratchMove', deck, seconds: 0.01 })
        if (i === 500) t.apply({ type: 'scratchEnd', deck })
        t.process(l, r)
      }
    } finally {
      globalThis.Float32Array = Real
    }
    expect(constructed).toBe(0)
  })
})

describe('loops and hot cues', () => {
  test('a loop repeats, and playback carries on once it is left', () => {
    const t = loaded()
    t.apply({ type: 'loop', deck, startSec: 0.1, endSec: 0.2 })
    t.apply({ type: 'play', deck })
    for (let i = 0; i < 600; i++) {
      run(t, 1)
      expect(t.state().positionSec).toBeLessThan(0.2)
    }
    expect(t.state().looping).toBe(true)
    t.apply({ type: 'loopOff', deck })
    run(t, 60)
    expect(t.state().positionSec).toBeGreaterThan(0.2)
  })

  test('a loop keeps exact time over many repeats', () => {
    const t = loaded()
    t.apply({ type: 'loop', deck, startSec: 0, endSec: 0.1 })
    t.apply({ type: 'play', deck })
    run(t, 3000)
    expect(t.state().positionSec).toBeCloseTo(((3000 * BLOCK) / SR) % 0.1, 6)
  })

  test('shortening a loop past the playhead folds it back in', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.35 })
    t.apply({ type: 'loop', deck, startSec: 0.1, endSec: 0.2 })
    expect(t.state().positionSec).toBeCloseTo(0.15, 6)
  })

  test('jumping outside a loop leaves it', () => {
    const t = loaded()
    t.apply({ type: 'loop', deck, startSec: 0, endSec: 0.2 })
    t.apply({ type: 'shift', deck, seconds: 0.5 })
    expect(t.state().looping).toBe(false)
  })

  test('a hot cue starts a stopped deck from its spot', () => {
    const t = loaded()
    t.apply({ type: 'hotCue', deck, seconds: 0.5 })
    expect(t.state().playing).toBe(true)
    expect(t.state().positionSec).toBeCloseTo(0.5, 6)
  })

  test('setCue moves a stopped deck and its cue point, and leaves a playing one alone', () => {
    const t = loaded()
    t.apply({ type: 'setCue', deck, seconds: 0.4 })
    expect(t.state().positionSec).toBeCloseTo(0.4, 6)
    expect(t.state().cueSec).toBeCloseTo(0.4, 6)
    t.apply({ type: 'play', deck })
    t.apply({ type: 'setCue', deck, seconds: 0.1 })
    expect(t.state().cueSec).toBeCloseTo(0.4, 6)
  })

  test('a gated hot cue plays while held, then goes back to it and stops', () => {
    const t = loaded()
    t.apply({ type: 'hotCue', deck, seconds: 0.5, gate: true })
    expect(t.state().playing).toBe(false)
    expect(t.state().cueSec).toBeCloseTo(0.5, 6)
    run(t, 10)
    expect(t.state().positionSec).toBeGreaterThan(0.52)
    t.apply({ type: 'cueUp', deck })
    expect(t.state().positionSec).toBeCloseTo(0.5, 6)
    run(t, 10)
    expect(t.state().positionSec).toBeCloseTo(0.5, 6)
  })

  test('pressing play during a gated hot cue keeps it playing', () => {
    const t = loaded()
    t.apply({ type: 'hotCue', deck, seconds: 0.5, gate: true })
    t.apply({ type: 'play', deck })
    t.apply({ type: 'cueUp', deck })
    run(t, 10)
    expect(t.state().playing).toBe(true)
    expect(t.state().positionSec).toBeGreaterThan(0.52)
  })

  test('a hot cue on a playing deck keeps its place in the beat', () => {
    const t = loaded()
    t.apply({ type: 'seek', deck, seconds: 0.33 })
    t.apply({ type: 'play', deck })
    // Beats every 0.1 s: 0.33 is 0.3 into a beat, so a cue at 0.6 lands at 0.63.
    t.apply({ type: 'hotCue', deck, seconds: 0.6, grid: { firstBeatSec: 0, beatSec: 0.1 } })
    expect(t.state().positionSec).toBeCloseTo(0.63, 6)
    // 0.08 into a beat is nearer the next one: land just before the cue.
    t.apply({ type: 'seek', deck, seconds: 0.18 })
    t.apply({ type: 'hotCue', deck, seconds: 0.6, grid: { firstBeatSec: 0, beatSec: 0.1 } })
    expect(t.state().positionSec).toBeCloseTo(0.58, 6)
  })
})
