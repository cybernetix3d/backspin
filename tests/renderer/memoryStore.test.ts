import { describe, expect, test } from 'vitest'
import {
  memoryFromRekordbox,
  savedMemoryCues,
  saveMemoryCues
} from '../../src/renderer/src/memoryStore'

const store = (): Pick<Storage, 'getItem' | 'setItem'> => {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }
}

describe('saved memory cues', () => {
  test('come back as saved, and none saved is null', () => {
    const s = store()
    expect(savedMemoryCues(s, 'a.mp3')).toBeNull()
    saveMemoryCues(s, 'a.mp3', [{ sec: 4, endSec: 6, name: 'Loop' }])
    expect(savedMemoryCues(s, 'a.mp3')).toEqual([{ sec: 4, endSec: 6, name: 'Loop' }])
  })

  test('damaged entries are dropped, not trusted', () => {
    const s = store()
    s.setItem('memory-cues:a.mp3', JSON.stringify([{ sec: -1 }, { sec: 3, endSec: 2 }, 'x', null]))
    expect(savedMemoryCues(s, 'a.mp3')).toEqual([{ sec: 3, endSec: null, name: '' }])
    s.setItem('memory-cues:b.mp3', '{oops')
    expect(savedMemoryCues(s, 'b.mp3')).toBeNull()
  })

  test("rekordbox's are times only", () => {
    expect(memoryFromRekordbox([1.5])).toEqual([{ sec: 1.5, endSec: null, name: '' }])
    expect(memoryFromRekordbox(undefined)).toEqual([])
  })
})
