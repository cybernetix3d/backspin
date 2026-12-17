import { expect, test } from 'vitest'
import { savedDrops, saveDrops } from '../../src/renderer/src/dropStore'

function fakeStore(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
  items: Map<string, string>
} {
  const items = new Map<string, string>()
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key)
  }
}

const NONE = { marks: [], rejected: [] }

test('saved drops come back as they were saved, per track', () => {
  const store = fakeStore()
  saveDrops(store, 'a.mp3', { marks: [30, 90.5], rejected: [60] })
  expect(savedDrops(store, 'a.mp3')).toEqual({ marks: [30, 90.5], rejected: [60] })
  expect(savedDrops(store, 'b.mp3')).toEqual(NONE)
})

test('a track with nothing saved, or with unreadable saves, has no marks', () => {
  const store = fakeStore()
  expect(savedDrops(store, 'a.mp3')).toEqual(NONE)
  for (const text of ['not json', '[1,2]', 'null', '{"marks":5}', '{"marks":[1]}']) {
    store.items.set('drops:a.mp3', text)
    expect(savedDrops(store, 'a.mp3')).toEqual(NONE)
  }
})

test('numbers that are not times are dropped', () => {
  const store = fakeStore()
  store.items.set('drops:a.mp3', '{"marks":[10,"x",null,-5,20],"rejected":[1e999,30]}')
  expect(savedDrops(store, 'a.mp3')).toEqual({ marks: [10, 20], rejected: [30] })
})

test('saving nothing removes the saved entry', () => {
  const store = fakeStore()
  saveDrops(store, 'a.mp3', { marks: [30], rejected: [] })
  expect(store.items.size).toBe(1)
  saveDrops(store, 'a.mp3', { marks: [], rejected: [] })
  expect(store.items.size).toBe(0)
})
