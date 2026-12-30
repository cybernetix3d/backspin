import { describe, expect, it } from 'vitest'
import { TIPS, TipStore } from '../../src/renderer/src/tips'

const storage = (): Pick<Storage, 'getItem' | 'setItem'> => {
  const kept = new Map<string, string>()
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) }
}

describe('tips', () => {
  it('shows each tip for a moment once, then nothing', () => {
    const tips = new TipStore(storage())
    const shown: string[] = []
    for (let tip = tips.pick('loaded', false); tip !== null; tip = tips.pick('loaded', false)) {
      shown.push(tip.id)
      tips.next(tip)
    }
    expect(shown).toEqual(TIPS.filter((t) => t.moment === 'loaded').map((t) => t.id))
  })

  it('stays quiet for a moment after its tip is closed, until the next start', () => {
    const store = storage()
    const tips = new TipStore(store)
    const first = tips.pick('library', false)!
    tips.close(first)
    expect(tips.pick('library', false)).toBeNull()
    expect(tips.pick('both', false)).not.toBeNull()
    const later = new TipStore(store).pick('library', false)
    expect(later).not.toBeNull()
    expect(later?.id).not.toBe(first.id)
  })

  it('keeps FLX4 tips for the FLX4 and keyboard tips for a laptop', () => {
    const ids = (controller: boolean): string[] => {
      const tips = new TipStore(storage())
      const out: string[] = []
      for (const moment of ['library', 'loaded', 'both'] as const)
        for (let t = tips.pick(moment, controller); t !== null; t = tips.pick(moment, controller)) {
          out.push(t.id)
          tips.next(t)
        }
      return out
    }
    expect(ids(true)).toContain('flx4-browse')
    expect(ids(true)).not.toContain('deck-keys')
    expect(ids(false)).toContain('deck-keys')
    expect(ids(false)).not.toContain('flx4-browse')
  })

  it('can be turned off for good, and started again', () => {
    const store = storage()
    const tips = new TipStore(store)
    const first = tips.pick('library', false)!
    tips.next(first)
    tips.turn(false)
    expect(new TipStore(store).pick('library', false)).toBeNull()
    tips.turn(true)
    expect(tips.pick('library', false)).toBe(first)
  })

  it('copes with a broken saved list', () => {
    expect(new TipStore({ getItem: () => '{', setItem: () => {} }).on).toBe(true)
  })
})
