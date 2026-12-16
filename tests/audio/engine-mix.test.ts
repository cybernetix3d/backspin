import { describe, expect, test } from 'vitest'
import { EngineCore } from '../../src/audio/core/engine-core'

const SR = 48000
const BLOCK = 128

describe('EngineCore', () => {
  test('routes commands to the right deck and reports state', () => {
    const core = new EngineCore(SR)
    expect(core.apply({ type: 'load', deck: 1, channels: [new Float32Array(SR)], sampleRate: SR })).toBe(true)
    core.apply({ type: 'play', deck: 1 })
    const s = core.state()
    expect(s[0].loaded).toBe(false)
    expect(s[1].loaded).toBe(true)
    expect(s[1].playing).toBe(true)
  })

  test('refuses a load onto a playing deck', () => {
    const core = new EngineCore(SR)
    core.apply({ type: 'load', deck: 0, channels: [new Float32Array(SR)], sampleRate: SR })
    core.apply({ type: 'play', deck: 0 })
    expect(core.apply({ type: 'load', deck: 0, channels: [new Float32Array(10)], sampleRate: SR })).toBe(false)
    expect(core.state()[0].durationSec).toBe(1)
  })

  test('renders interleaved frames for the sound card', () => {
    const core = new EngineCore(SR)
    core.apply({ type: 'load', deck: 0, channels: [new Float32Array(SR).fill(0.25)], sampleRate: SR })
    core.apply({ type: 'play', deck: 0 })
    const buf = new Float32Array(BLOCK * 4)
    for (let i = 0; i < 60; i++) core.renderInterleaved(buf)
    for (let i = 0; i < BLOCK * 4; i++) expect(buf[i]).toBeCloseTo(0.25, 6)
  })

  test('keeps position and speed when the output rate changes', () => {
    const core = new EngineCore(48000)
    core.apply({ type: 'load', deck: 0, channels: [new Float32Array(44100 * 2)], sampleRate: 44100 })
    core.apply({ type: 'seek', deck: 0, seconds: 1 })
    core.setOutputRate(44100)
    core.apply({ type: 'play', deck: 0 })
    core.renderInterleaved(new Float32Array(BLOCK * 4))
    expect(core.state()[0].positionSec).toBeCloseTo(1 + BLOCK / 44100, 9)
  })

  test('survives junk commands', () => {
    const core = new EngineCore(SR)
    // @ts-expect-error deliberately malformed
    expect(() => core.apply({ type: 'play', deck: 7 })).not.toThrow()
    // @ts-expect-error deliberately malformed
    expect(() => core.apply({ type: 'nonsense' })).not.toThrow()
  })
})
