import { describe, expect, it } from 'vitest'
import { trackLoudness } from '../../src/renderer/src/loudnessStore'

const store = (): Pick<Storage, 'getItem' | 'setItem'> => {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }
}
const loud = [Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i / 3))]

describe('track loudness', () => {
  it('is measured once, then read back', () => {
    const s = store()
    const first = trackLoudness(s, 'a.mp3', loud, 8000)
    expect(first).not.toBeNull()
    // Silent audio now, but the kept reading wins.
    expect(trackLoudness(s, 'a.mp3', [new Float32Array(16000)], 8000)).toBe(first)
  })

  it('a damaged or old reading is measured again', () => {
    const s = store()
    s.setItem('loudness:a.mp3', '{bad')
    expect(trackLoudness(s, 'a.mp3', loud, 8000)).not.toBeNull()
    s.setItem('loudness:b.mp3', JSON.stringify({ v: 0, db: -99 }))
    expect(trackLoudness(s, 'b.mp3', loud, 8000)).not.toBe(-99)
  })
})
