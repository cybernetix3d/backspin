import { expect, it } from 'vitest'
import { BUILD_PADS } from '../../src/shared/build'
import {
  cutClip,
  initialTrim,
  readProgram,
  regionAt,
  seconds,
  testBeat
} from '../../src/renderer/src/studioModel'

it('keeps the start and end on the recording and limits each pad to 30 seconds', () => {
  expect(regionAt(350, 200, 60)).toEqual({ start: 200, end: 230 })
  expect(regionAt(350, 349, 4)).toEqual({ start: 346, end: 350 })
  expect(regionAt(0.004, -1, 4)).toEqual({ start: 0, end: 0.004 })
})

it('trims at the source rate, reverses each channel, applies gain and fades the new edges', () => {
  const left = new Float32Array([0, 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0])
  const source = { name: 'Vox', sampleRate: 1000, channels: [left, left.map((n) => -n)] }
  const clip = cutClip(
    source,
    { start: 0.002, end: 0.007 },
    { fadeIn: 2, fadeOut: 1, reverse: true, gain: 20 * Math.log10(2) },
    ' Shout '
  )
  expect(clip.name).toBe('Shout')
  expect(Array.from(clip.channels[0])).toEqual(Array.from(new Float32Array([0, 0.4, 0.6, 0.4, 0])))
  expect(clip.channels[1][2]).toBeCloseTo(-0.6)
  expect(left[2]).toBeCloseTo(0.1)
  expect(() => cutClip(source, { start: 0, end: 0 }, initialTrim, '')).toThrow()
})

it('renders a repeatable bar of audible test audio without clipping', () => {
  for (const bpm of [60, 123, 128, 200]) {
    const loop = testBeat(bpm)
    expect(seconds(loop)).toBeCloseTo(240 / bpm, 4)
    const peak = loop.channels[0].reduce((p, n) => Math.max(p, Math.abs(n)), 0)
    expect(peak).toBeGreaterThan(0.4)
    expect(peak).toBeLessThanOrEqual(1)
  }
})

it('restores all the presets and custom builds without affecting neighbouring pads', () => {
  BUILD_PADS.forEach((p, i) => {
    const program = { ...p, name: 'Lift', bars: 32 }
    expect(readProgram(JSON.stringify(program), i)).toEqual(program)
  })
  for (const lanes of [
    { roll: [[0, 0.12]] },
    { noise: [[0, 1.01]] },
    {
      echo: [
        [1, 1],
        [0, 0]
      ]
    },
    { echoBeats: [] },
    {
      reverb: [
        [0, 1],
        [0, 0]
      ]
    },
    { unknown: [[0, 1]] },
    null
  ])
    expect(readProgram(JSON.stringify({ ...BUILD_PADS[0], lanes }), 4)).toBe(BUILD_PADS[4])
  expect(readProgram('bad', 2)).toBe(BUILD_PADS[2])
})
