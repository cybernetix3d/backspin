import { describe, expect, test } from 'vitest'
import {
  crossfaderGain,
  eqGain,
  faderGain,
  fromCentre,
  trimGain
} from '../../../src/audio/core/curves'
import { Mixer } from '../../../src/audio/core/mix'
import { DeckTransport } from '../../../src/audio/core/transport'
import { neutralMixer, type MixerPositions } from '../../../src/shared/mixer'

const SR = 48000
const N = 128

function tone(hz: number, level: number): DeckTransport {
  const d = new DeckTransport(SR)
  if (level === 0) return d
  d.load(
    [Float32Array.from({ length: SR }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / SR))],
    SR
  )
  d.apply({ type: 'play', deck: 0 })
  return d
}

/** Peak on each output over the second half of a 0.8 s run. */
function peaks(
  a: DeckTransport,
  b: DeckTransport,
  change: (p: MixerPositions) => void,
  channels = 4
): number[] {
  const p = neutralMixer(1)
  change(p)
  const m = new Mixer(SR)
  m.set(p)
  const out = Array.from({ length: channels }, () => new Float32Array(N))
  const top = out.map(() => 0)
  for (let k = 0; k < 300; k++) {
    m.render([a, b], out)
    if (k >= 150)
      out.forEach((ch, c) => ch.forEach((v) => (top[c] = Math.max(top[c], Math.abs(v)))))
  }
  return top
}
const silent = (): DeckTransport => tone(0, 0)

describe('curves', () => {
  test('the centre click is neutral even when slightly off', () => {
    for (const pos of [0.485, 0.5, 0.515]) {
      expect(trimGain(pos)).toBe(1)
      expect(eqGain(pos)).toBe(1)
      expect(fromCentre(pos)).toBe(0)
    }
  })
  test('ends: silent on the left, +9 dB trim and +6 dB EQ on the right', () => {
    expect(trimGain(0)).toBe(0)
    expect(eqGain(0)).toBe(0)
    expect(trimGain(1)).toBeCloseTo(2.818, 3)
    expect(eqGain(1)).toBeCloseTo(1.995, 3)
  })
  test('fader ends are fully shut and fully open', () => {
    expect([faderGain(0), faderGain(1)]).toEqual([0, 1])
  })
  test('crossfader: both full in the middle, the far deck silent at each end, falling all the way', () => {
    expect([crossfaderGain(0.5, 0), crossfaderGain(0.5, 1)]).toEqual([1, 1])
    expect([crossfaderGain(0, 0), crossfaderGain(0, 1)]).toEqual([1, 0])
    expect([crossfaderGain(1, 0), crossfaderGain(1, 1)]).toEqual([0, 1])
    for (let x = 0.5; x < 0.98; x += 0.02)
      expect(crossfaderGain(x + 0.02, 0)).toBeLessThan(crossfaderGain(x, 0))
  })
})

describe('Mixer', () => {
  test('a centred EQ leaves every frequency at its own level', () => {
    for (const hz of [60, 250, 800, 2500, 9000]) {
      expect(peaks(tone(hz, 0.5), silent(), () => {})[0]).toBeCloseTo(0.5, 2)
    }
  })

  test('each EQ band kills its own range and leaves the others', () => {
    const at = { low: 60, mid: 800, high: 10000 }
    for (const band of ['low', 'mid', 'high'] as const) {
      for (const [other, hz] of Object.entries(at)) {
        const level = peaks(tone(hz, 0.5), silent(), (p) => (p.channels[0][band] = 0))[0]
        if (other === band) expect(level).toBeLessThan(0.03)
        else expect(level).toBeGreaterThan(0.47)
      }
    }
  })

  test('filter: left takes out the highs, right takes out the lows', () => {
    const left = (p: MixerPositions): void => void (p.channels[0].filter = 0.15)
    const right = (p: MixerPositions): void => void (p.channels[0].filter = 0.85)
    expect(peaks(tone(8000, 0.5), silent(), left)[0]).toBeLessThan(0.02)
    expect(peaks(tone(60, 0.5), silent(), left)[0]).toBeGreaterThan(0.42)
    expect(peaks(tone(60, 0.5), silent(), right)[0]).toBeLessThan(0.02)
    expect(peaks(tone(8000, 0.5), silent(), right)[0]).toBeGreaterThan(0.42)
  })

  test('a cued deck is heard in the headphones with its fader down, and not in the master', () => {
    const top = peaks(tone(800, 0.5), silent(), (p) => {
      p.channels[0].fader = 0
      p.cue[0] = true
      p.headphoneMix = 0
    })
    expect(top[0]).toBe(0)
    expect(top[2]).toBeCloseTo(0.5, 2)
  })

  test('headphone mix: cue only, half each, master only', () => {
    const phones = (mix: number): number =>
      peaks(tone(800, 0.4), silent(), (p) => {
        p.channels[0].fader = 0.5 // a quarter of the level reaches the master
        p.cue[0] = true
        p.headphoneMix = mix
      })[2]
    expect(phones(0)).toBeCloseTo(0.4, 2)
    expect(phones(0.5)).toBeCloseTo(0.25, 2)
    expect(phones(1)).toBeCloseTo(0.1, 2)
  })

  test('master cue keeps the master in the headphones with the mix knob on cue', () => {
    const top = peaks(tone(800, 0.5), silent(), (p) => {
      p.headphoneMix = 0
      p.cueMaster = true
    })
    expect(top[2]).toBeCloseTo(0.5, 2)
  })

  test('two full tracks stay under full level; one alone is untouched', () => {
    expect(peaks(tone(800, 0.9), tone(800, 0.9), () => {})[0]).toBeLessThanOrEqual(0.981)
    expect(peaks(tone(800, 0.9), silent(), () => {})[0]).toBeCloseTo(0.9, 2)
  })

  test('works on 2 channels', () => {
    expect(peaks(tone(800, 0.5), silent(), () => {}, 2)[1]).toBeCloseTo(0.5, 2)
  })

  test('slamming any control does not click', () => {
    const moves: ((p: MixerPositions) => void)[] = [
      (p) => (p.channels[0].fader = 0),
      (p) => (p.crossfader = 1),
      (p) => (p.channels[0].low = 0),
      (p) => (p.channels[0].filter = 0),
      (p) => (p.channels[0].filter = 1)
    ]
    for (const move of moves) {
      const m = new Mixer(SR)
      const decks: [DeckTransport, DeckTransport] = [tone(100, 0.5), silent()]
      const out = [new Float32Array(N), new Float32Array(N)]
      let last = 0
      let worst = 0
      for (let k = 0; k < 200; k++) {
        if (k === 100) {
          const p = neutralMixer(1)
          move(p)
          m.set(p)
        }
        m.render(decks, out)
        for (const v of out[0]) {
          if (k > 50) worst = Math.max(worst, Math.abs(v - last))
          last = v
        }
      }
      expect(worst).toBeLessThan(0.02) // the tone itself moves 0.0065 a sample
    }
  })

  test('reports the deck level once, then starts again', () => {
    const m = new Mixer(SR)
    const out = [new Float32Array(N), new Float32Array(N)]
    const decks: [DeckTransport, DeckTransport] = [tone(800, 0.5), silent()]
    for (let k = 0; k < 50; k++) m.render(decks, out)
    expect(m.takeLevel(0)).toBeGreaterThan(0.45)
    expect(m.takeLevel(0)).toBe(0)
    expect(m.takeLevel(1)).toBe(0)
  })
})

describe('auto gain', () => {
  function level(gain: number, trim = 0.5): number {
    const m = new Mixer(SR)
    const p = neutralMixer(1)
    p.channels[0].trim = trim
    m.set(p)
    m.setAutoGain(0, gain)
    const a = tone(1000, 0.2)
    const out = Array.from({ length: 4 }, () => new Float32Array(N))
    let top = 0
    for (let k = 0; k < 300; k++) {
      m.render([a, silent()], out)
      if (k >= 150) out[0].forEach((v) => (top = Math.max(top, Math.abs(v))))
    }
    return top
  }

  test('scales the deck along with its trim', () => {
    expect(level(0.5) / level(1)).toBeCloseTo(0.5, 2)
    expect(level(0.5, 1) / level(1, 1)).toBeCloseTo(0.5, 2)
  })

  test('nonsense is taken as no change', () => {
    expect(level(Number.NaN)).toBeCloseTo(level(1), 4)
    expect(level(-2)).toBeCloseTo(level(1), 4)
  })
})
