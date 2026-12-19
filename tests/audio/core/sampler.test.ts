import { describe, expect, test } from 'vitest'
import { EngineCore } from '../../../src/audio/core/engine-core'
import { Sampler, SAMPLER_VOLUME } from '../../../src/audio/core/sampler'

const SR = 48000
const BLOCK = 128

const dc = (seconds: number, value: number, rate = SR): Float32Array =>
  new Float32Array(Math.round(seconds * rate)).fill(value)

/** Runs the sampler alone for `blocks` blocks and returns its output, left channel. */
function run(s: Sampler, blocks: number): Float32Array {
  const out = new Float32Array(blocks * BLOCK)
  const l = new Float32Array(BLOCK)
  const r = new Float32Array(BLOCK)
  for (let k = 0; k < blocks; k++) {
    l.fill(0)
    r.fill(0)
    s.run(l, r)
    out.set(l, k * BLOCK)
  }
  return out
}

describe('Sampler', () => {
  test('plays a slot once, at its volume, then reports it finished', () => {
    const s = new Sampler(SR)
    s.load(2, [dc(0.01, 0.5)], SR)
    expect(s.loaded).toEqual([false, false, true, false, false, false, false, false])
    s.play(2)
    expect(s.playing[2]).toBe(true)
    s.changed = false
    const out = run(s, 8)
    expect(out[0]).toBeCloseTo(0.5 * SAMPLER_VOLUME, 6)
    expect(out[479]).toBeCloseTo(0.5 * SAMPLER_VOLUME, 6)
    expect(out[480]).toBe(0)
    expect(s.playing[2]).toBe(false)
    expect(s.changed).toBe(true)
  })

  test('plays a sound made at another rate at the right speed', () => {
    const s = new Sampler(SR)
    // A second at 44.1 kHz still lasts a second.
    s.load(0, [dc(1, 0.5, 44100)], 44100)
    s.play(0)
    const out = run(s, Math.ceil((1.1 * SR) / BLOCK))
    let last = 0
    for (let i = 0; i < out.length; i++) if (out[i] !== 0) last = i
    expect(last / SR).toBeCloseTo(1, 3)
  })

  test('stop fades out in about 5 ms', () => {
    const s = new Sampler(SR)
    s.load(0, [dc(1, 0.5)], SR)
    s.play(0)
    run(s, 2)
    s.stop(0)
    expect(s.playing[0]).toBe(false)
    const out = run(s, 4)
    expect(out[0]).toBeGreaterThan(0.3)
    expect(out[120]).toBeLessThan(out[0])
    for (let i = 240; i < out.length; i++) expect(out[i]).toBe(0)
  })

  test('playing again restarts from the start without a click', () => {
    const s = new Sampler(SR)
    const ramp = new Float32Array(SR)
    for (let i = 0; i < SR; i++) ramp[i] = (0.5 * i) / SR
    s.load(0, [ramp], SR)
    s.play(0)
    run(s, 100)
    s.play(0)
    const out = run(s, 1)
    // The old voice (about 0.13) fades while the new one starts from 0.
    expect(out[0]).toBeCloseTo(0.5 * (12800 / SR) * SAMPLER_VOLUME, 2)
    expect(out[127]).toBeLessThan(out[0])
  })

  test('the volume and clearing', () => {
    const s = new Sampler(SR)
    s.load(0, [dc(1, 0.5)], SR)
    s.setVolume(0.2)
    s.play(0)
    const out = run(s, 20)
    expect(out[out.length - 1]).toBeCloseTo(0.1, 4)
    s.clear(0)
    expect(s.loaded[0]).toBe(false)
    expect(s.playing[0]).toBe(false)
    s.play(0) // an empty slot does nothing
    expect(s.playing[0]).toBe(false)
  })
})

describe('Sampler in the engine', () => {
  /** A silent track, so the master carries the sampler alone. */
  function engine(): { core: EngineCore; events: boolean[][][] } {
    const core = new EngineCore(SR)
    const events: boolean[][][] = []
    core.onSampler = (loaded, playing) => events.push([loaded, playing])
    core.apply({ type: 'load', deck: 0, channels: [dc(10, 0)], sampleRate: SR })
    return { core, events }
  }

  function render(core: EngineCore, blocks: number): Float32Array {
    const out = new Float32Array(blocks * BLOCK)
    const bufs = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
    for (let k = 0; k < blocks; k++) {
      core.render(bufs)
      out.set(bufs[0], k * BLOCK)
    }
    return out
  }

  const first = (x: Float32Array): number => x.findIndex((v) => v !== 0)

  test('goes into the master and the recording, and reports changes', () => {
    const { core, events } = engine()
    const recorded: Float32Array[] = []
    core.onRecorded = (samples) => recorded.push(samples)
    core.record(true)
    core.apply({ type: 'sampleLoad', slot: 1, channels: [dc(0.1, 0.4)], sampleRate: SR })
    expect(events.at(-1)?.[0][1]).toBe(true)
    core.apply({ type: 'samplePlay', slot: 1 })
    expect(events.at(-1)?.[1][1]).toBe(true)
    const out = render(core, 10)
    expect(out[0]).toBeCloseTo(0.4 * SAMPLER_VOLUME, 5)
    core.record(false)
    const take = recorded.at(-1)!
    expect(take[0]).toBeCloseTo(0.4 * SAMPLER_VOLUME, 5) // left
    expect(take[1]).toBeCloseTo(0.4 * SAMPLER_VOLUME, 5) // right
    render(core, 30)
    core.state()
    expect(events.at(-1)?.[1][1]).toBe(false)
  })

  test("with a grid it starts on the deck's next beat", () => {
    const { core } = engine()
    core.apply({ type: 'play', deck: 0 })
    core.apply({ type: 'sampleLoad', slot: 0, channels: [dc(0.5, 0.4)], sampleRate: SR })
    render(core, 100) // 12800 frames: the deck is at 0.2667 s
    const pos = core.state()[0].positionSec
    core.apply({ type: 'samplePlay', slot: 0, grid: { deck: 0, firstBeatSec: 0.1, beatSec: 0.5 } })
    const out = render(core, 200)
    expect(first(out)).toBe(Math.round((0.6 - pos) * SR))
  })

  test("the beat follows the deck's tempo", () => {
    const { core } = engine()
    core.apply({ type: 'setRate', deck: 0, rate: 1.25 })
    core.apply({ type: 'play', deck: 0 })
    core.apply({ type: 'sampleLoad', slot: 0, channels: [dc(0.5, 0.4)], sampleRate: SR })
    render(core, 50)
    const pos = core.state()[0].positionSec
    core.apply({ type: 'samplePlay', slot: 0, grid: { deck: 0, firstBeatSec: 0, beatSec: 0.5 } })
    expect(first(render(core, 200))).toBe(Math.round(((0.5 - pos) / 1.25) * SR))
  })

  test('plays at once when the beat is under 30 ms away, or the deck is stopped', () => {
    const { core } = engine()
    core.apply({ type: 'sampleLoad', slot: 0, channels: [dc(0.5, 0.4)], sampleRate: SR })
    core.apply({ type: 'samplePlay', slot: 0, grid: { deck: 0, firstBeatSec: 0.3, beatSec: 0.5 } })
    expect(first(render(core, 2))).toBe(0)
    core.apply({ type: 'sampleStop', slot: 0 })
    render(core, 10)
    core.apply({ type: 'play', deck: 0 })
    render(core, 100) // 0.2667 s, the beat at 0.28 s is 13 ms away
    core.apply({ type: 'samplePlay', slot: 0, grid: { deck: 0, firstBeatSec: 0.28, beatSec: 0.5 } })
    expect(first(render(core, 2))).toBe(0)
  })

  test.each([0.005, 0.029, 0.031])('handles a pad hit %s seconds after the beat', (late) => {
    const { core } = engine()
    const rate = 1.25
    const grid = { deck: 0, firstBeatSec: 0.1, beatSec: 0.5 } as const
    const seconds = grid.firstBeatSec + grid.beatSec + late * rate
    core.apply({ type: 'setRate', deck: 0, rate })
    core.apply({ type: 'seek', deck: 0, seconds })
    core.apply({ type: 'play', deck: 0 })
    core.apply({ type: 'sampleLoad', slot: 0, channels: [dc(0.1, 0.4)], sampleRate: SR })
    core.apply({ type: 'samplePlay', slot: 0, grid })
    const nextBeat = Math.round((grid.beatSec / rate - late) * SR)
    expect(first(render(core, 160))).toBe(late < 0.03 ? 0 : nextBeat)
  })

  test('stop while waiting for the beat means it never plays', () => {
    const { core, events } = engine()
    core.apply({ type: 'play', deck: 0 })
    core.apply({ type: 'sampleLoad', slot: 0, channels: [dc(0.5, 0.4)], sampleRate: SR })
    core.apply({ type: 'samplePlay', slot: 0, grid: { deck: 0, firstBeatSec: 0.25, beatSec: 0.5 } })
    expect(events.at(-1)?.[1][0]).toBe(true)
    core.apply({ type: 'sampleStop', slot: 0 })
    expect(events.at(-1)?.[1][0]).toBe(false)
    expect(first(render(core, 300))).toBe(-1)
  })
})
