import { expect, test, vi } from 'vitest'
import { BLOCK_FRAMES, EngineCore } from '../../../src/audio/core/engine-core'
import type { EngineCommand } from '../../../src/shared/types'
import { BUILD_PADS } from '../../../src/shared/build'

const rate = 48000
const clip = (value: number, frames = 4800): Float32Array => new Float32Array(frames).fill(value)
const preview = {
  type: 'preview',
  sampleRate: rate,
  channels: [clip(0.4)],
  headphones: false,
  loop: false
} as const satisfies EngineCommand

function render(core: EngineCore, frames: number, channels = 4): Float32Array[] {
  const block = Array.from({ length: channels }, () => new Float32Array(BLOCK_FRAMES))
  const audio = block.map(() => new Float32Array(frames))
  for (let i = 0; i < frames; i += BLOCK_FRAMES) {
    core.render(block)
    block.forEach((data, c) => audio[c].set(data.subarray(0, frames - i), i))
  }
  return audio
}

test.each(BUILD_PADS.slice(0, 4))(
  'the $kind preset changes audio and releases on the drop',
  (preset) => {
    const core = new EngineCore(rate)
    const source = Float32Array.from(
      { length: 120000 },
      (_, i) => 0.3 * Math.sin((2 * Math.PI * i * 83) / rate)
    )
    core.apply({
      ...preview,
      channels: [source],
      build: { recipe: { ...preset, bars: 1 }, bpm: 120 }
    })
    const [out] = render(core, 121000, 2)
    let difference = 0
    for (let i = 48000; i < 96000; i++) difference += Math.abs(out[i] - source[i] * 0.5)
    expect(difference / 48000).toBeGreaterThan(0.005)
    expect(out.every((n) => Number.isFinite(n) && Math.abs(n) <= 0.981)).toBe(true)
    expect(out[103456]).toBeCloseTo(source[103456] * 0.5, 5)
    expect(out.subarray(120000).some(Boolean)).toBe(false)
  }
)

test('phones stay off the master, even with a stereo-only device', () => {
  const core = new EngineCore(rate)
  core.apply({ ...preview, headphones: true, channels: [clip(0.5), clip(-0.25)] })
  const stereo = render(core, 256, 2)
  expect(stereo.every((channel) => !channel.some(Boolean))).toBe(true)
  const native = new Float32Array(BLOCK_FRAMES * 4)
  core.renderInterleaved(native)
  expect(Array.from(native.slice(0, 4))).toEqual([0, 0, 0.25, -0.125])
})

test('speaker audition is limited and leaves the recording, phones, decks and sampler alone', () => {
  const core = new EngineCore(rate)
  const before = core.state()
  core.onSampler = vi.fn()
  core.onRecorded = vi.fn()
  core.record(true)
  core.apply({ ...preview, channels: [clip(4)] })
  const [l, r, pl, pr] = render(core, 512)
  core.record(false)
  expect(l[300]).toBeCloseTo(0.98)
  expect(r[300]).toBe(l[300])
  expect(pl.some(Boolean) || pr.some(Boolean)).toBe(false)
  expect(core.onRecorded).toHaveBeenCalledWith(new Float32Array(1024), rate, true)
  expect(core.state()).toEqual(before)
  expect(core.onSampler).not.toHaveBeenCalled()
})

test('a mono sample resamples and finishes at the same elapsed time through a device change', () => {
  const core = new EngineCore(rate)
  core.apply({ ...preview, sampleRate: rate / 2 })
  const [l, r] = render(core, 4096)
  expect(l[4095]).toBeCloseTo(0.2)
  expect(l).toEqual(r)
  core.setOutputRate(rate / 2)
  const [end] = render(core, 4096)
  expect(end[2751]).toBeGreaterThan(0)
  expect(end.subarray(2752).some(Boolean)).toBe(false)
})

test('looping and replacing a clip fades it out, and stop releases the new voice', () => {
  const core = new EngineCore(rate)
  core.apply({ ...preview, loop: true })
  expect(render(core, 5120)[0][5119]).toBeCloseTo(0.2)
  core.apply({ ...preview, headphones: true })
  const [speakers, , phones] = render(core, 512)
  expect(speakers[0]).toBeGreaterThan(speakers[80])
  expect(speakers[511]).toBe(0)
  expect(phones[511]).toBeCloseTo(0.2)
  core.apply({ type: 'previewStop' })
  const [, , stop] = render(core, 512)
  expect(stop[0]).toBeGreaterThan(0)
  expect(stop.subarray(150).some(Boolean)).toBe(false)
})

test('BUILD applies the actual filter to repeating input then plays one dry beat and stops', () => {
  const core = new EngineCore(rate)
  core.apply({
    ...preview,
    channels: [clip(0.4, 7000)],
    build: { recipe: { kind: 'build', bars: 1, lanes: { highpass: [[0, 1]] } }, bpm: 120 }
  })
  const [l] = render(core, 121000)
  expect(Math.abs(l[50000])).toBeLessThan(0.001)
  expect(l[97000]).toBeCloseTo(0.2)
  expect(l[118000]).toBeCloseTo(0.2)
  expect(l[119999]).toBeLessThan(0.002)
  expect(l.subarray(120000).some(Boolean)).toBe(false)
})

test('a roll on beat one holds the first beat, releases on the drop and repeats in time', () => {
  const core = new EngineCore(rate)
  const source = clip(-0.6, 120000)
  source.fill(0.6, 0, 24000)
  core.apply({
    ...preview,
    channels: [source],
    loop: true,
    build: { recipe: { kind: 'roll', bars: 1, lanes: { roll: [[0, 1]] } }, bpm: 120 }
  })
  const [l] = render(core, 152000)
  expect(l[30000]).toBeCloseTo(0.3)
  expect(l[97000]).toBeCloseTo(-0.3)
  expect(l[120000]).toBeCloseTo(l[0])
  expect(l[150000]).toBeCloseTo(0.3)
})
