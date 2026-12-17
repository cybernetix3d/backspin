import { describe, expect, test } from 'vitest'
import { EngineCore } from '../../src/audio/core/engine-core'
import { BUILD_PADS } from '../../src/shared/build'
import { neutralMixer } from '../../src/shared/mixer'
import type { EngineCommand } from '../../src/shared/types'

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

  describe('build-ups', () => {
    const SECONDS = 4
    const DROP_SEC = 2
    // Quiet, so the master limiter never reaches in and leaves its own tail after the drop.
    const tone = Float32Array.from({ length: SR * SECONDS }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 440 * i) / SR))
    const recipe = BUILD_PADS.find((p) => p.kind === 'build' && p.bars === 8)!
    const build = (deck: 0 | 1): EngineCommand => ({
      type: 'build',
      deck,
      recipe,
      startSec: 0,
      dropSec: DROP_SEC,
      grid: { firstBeatSec: 0, bpm: 120 }
    })

    /** Plays a tone on deck 0 (and on deck 1 if asked) and returns each deck's master sound, left side only. */
    const play = (commands: EngineCommand[], bothDecks = false): Float32Array => {
      const core = new EngineCore(SR)
      for (const deck of bothDecks ? ([0, 1] as const) : ([0] as const)) {
        core.apply({ type: 'load', deck, channels: [tone], sampleRate: SR })
        core.apply({ type: 'play', deck })
      }
      for (const c of commands) core.apply(c)
      const blocks = (SR * (DROP_SEC + 0.5)) / BLOCK
      const out = new Float32Array(Math.ceil(blocks) * BLOCK)
      const buf = new Float32Array(BLOCK * 4)
      for (let b = 0; b * BLOCK < out.length; b++) {
        core.renderInterleaved(buf)
        for (let i = 0; i < BLOCK; i++) out[b * BLOCK + i] = buf[i * 4]
      }
      return out
    }

    test('changes the sound until the drop, then the deck is back to normal', () => {
      const plain = play([])
      const built = play([build(0)])
      const drop = DROP_SEC * SR
      let differs = 0
      for (let i = 0; i < drop; i++) differs = Math.max(differs, Math.abs(built[i] - plain[i]))
      expect(differs).toBeGreaterThan(0.01)
      // The cut takes 2.5 ms, and the block holding the drop finishes first.
      for (let i = drop + BLOCK + 120; i < plain.length; i++) expect(built[i]).toBeCloseTo(plain[i], 6)
    })

    test('a build on one deck leaves the other deck alone', () => {
      const other = play([{ type: 'mixer', positions: { ...neutralMixer(1), crossfader: 1 } }], true)
      const built = play([{ type: 'mixer', positions: { ...neutralMixer(1), crossfader: 1 } }, build(0)], true)
      // Deck 0 is faded out by the crossfader, but its level takes a moment to reach silence.
      for (let i = SR / 10; i < other.length; i++) expect(built[i]).toBeCloseTo(other[i], 6)
    })
  })
})
