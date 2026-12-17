import { expect, test } from 'vitest'
import { Layout } from '../../src/renderer/src/layout'
import { addedText, lengthText } from '../../src/renderer/src/libraryText'

function storage(start: string | null = null): Pick<Storage, 'getItem' | 'setItem'> & { saved: string | null } {
  return {
    saved: start,
    getItem() {
      return this.saved
    },
    setItem(_key, value) {
      this.saved = value
    }
  }
}

test('the browse knob brings up the library, and pressing it goes back', () => {
  const l = new Layout(storage())
  expect(l.showLibrary()).toBe(false)
  expect(l.view.tab).toBe('library')
  expect(l.showLibrary()).toBe(true)
  l.toggleLibrary()
  expect(l.view.tab).toBe('controller')
})

test('it goes back to whichever library tab was used last', () => {
  const l = new Layout(storage())
  l.show('both')
  l.toggleLibrary()
  l.toggleLibrary()
  expect(l.view.tab).toBe('both')
})

test('the layout is remembered, and nonsense is ignored', () => {
  const s = storage()
  const l = new Layout(s)
  l.show('both')
  l.setSplit(5)
  expect(new Layout(s).view).toEqual({ tab: 'both', split: 0.75 })
  expect(new Layout(storage('{"tab":"gone","split":"x"}')).view).toEqual({ tab: 'controller', split: 0.55 })
  expect(new Layout(storage('{')).view.tab).toBe('controller')
})

test('lengths and dates read naturally', () => {
  const now = new Date(2026, 11, 16, 9).getTime()
  expect(lengthText(419.6)).toBe('7:00')
  expect(lengthText(null)).toBe('')
  expect(addedText(new Date(2026, 11, 16, 1).getTime(), now)).toBe('Today')
  expect(addedText(new Date(2026, 11, 15, 23).getTime(), now)).toBe('Yesterday')
  expect(addedText(new Date(2026, 11, 9).getTime(), now)).toBe('9 Dec')
  expect(addedText(new Date(2024, 1, 3).getTime(), now)).toBe('3 Feb 2024')
})
