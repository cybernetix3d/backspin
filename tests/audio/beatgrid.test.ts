import { describe, expect, test } from 'vitest'
import { findBeatGrid } from '../../src/audio/beatgrid'

const SR = 44100

/** A kick on every beat, a hat between, and noise underneath. */
function track(bpm: number, first: number, seconds: number): Float32Array {
  const out = new Float32Array(SR * seconds)
  let seed = 1
  const noise = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  for (let i = 0; i < out.length; i++) out[i] = noise() * 0.01
  const beat = 60 / bpm
  for (let t = first; t < seconds; t += beat) {
    const k = Math.round(t * SR)
    for (let i = 0; i < SR * 0.15 && k + i < out.length; i++) {
      out[k + i] += 0.8 * Math.exp(-i / (SR * 0.05)) * Math.sin((2 * Math.PI * 60 * i) / SR + 0.5)
    }
    const h = Math.round((t + beat / 2) * SR)
    for (let i = 0; i < SR * 0.03 && h + i < out.length; i++) out[h + i] += 0.3 * Math.exp(-i / (SR * 0.008)) * noise()
  }
  return out
}

describe('findBeatGrid', () => {
  for (const [bpm, first] of [[128, 0.2], [120, 0.013], [174, 0.1], [93.5, 0.4], [126.37, 0.31]]) {
    test(`${bpm} bpm`, () => {
      const grid = findBeatGrid([track(bpm, first, 60)], SR)
      expect(grid).not.toBeNull()
      expect(Math.abs((grid?.bpm ?? 0) - bpm)).toBeLessThan(0.03)
      const beat = 60 / bpm
      const off = ((((grid?.firstBeatSec ?? 0) - first) / beat + 1.5) % 1) - 0.5
      expect(Math.abs(off * beat)).toBeLessThan(0.008)
    })
  }

  test('a bass note swelling before each kick does not pull the beat early', () => {
    const t = track(128, 0.2, 40)
    const beat = 60 / 128
    for (let at = 0.2 + beat - 0.07; at < 39; at += beat) {
      const from = Math.round(at * SR)
      for (let i = 0; i < SR * 0.07; i++) t[from + i] += 0.4 * (i / (SR * 0.07)) * Math.sin((2 * Math.PI * 55 * i) / SR)
    }
    expect(Math.abs((findBeatGrid([t], SR)?.firstBeatSec ?? 0) - 0.2)).toBeLessThan(0.012)
  })

  test('silence and steady noise have no beat', () => {
    expect(findBeatGrid([new Float32Array(SR * 20)], SR)).toBeNull()
    const n = new Float32Array(SR * 30)
    let seed = 7
    for (let i = 0; i < n.length; i++) n[i] = ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
    expect(findBeatGrid([n], SR)).toBeNull()
  })

  test('finds a soft kick underneath sustained notes and a bright offbeat', () => {
    const audio = new Float32Array(50*SR)
    for (let i=0;i<audio.length;i++) {
      const t=i/SR
      const p=t%0.5
      audio[i]=(t<8||t>42?0.4:1)*(
        0.6*Math.exp(-p*13)*Math.sin(2*Math.PI*55*p)+0.13*Math.sin(Math.PI*440*t)+
        0.11*Math.sin(2*Math.PI*330*t)+0.09*Math.sin(2*Math.PI*261.63*t)+
        0.1*Math.sin(2*Math.PI*4178*t)*Math.exp(-((p+0.25)%0.5)*20))
    }
    const grid=findBeatGrid([audio],SR)
    expect(grid?.bpm).toBeCloseTo(120,1)
    expect(grid?.firstBeatSec).toBeLessThan(0.01)
  })
})
