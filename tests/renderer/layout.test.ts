import { expect, test } from 'vitest'
import { DEFAULT_ARRANGEMENT, Layout } from '../../src/renderer/src/layout'
import { addedText, lengthText } from '../../src/renderer/src/libraryText'

function storage(
  start: string | null = null
): Pick<Storage, 'getItem' | 'setItem'> & { saved: string | null } {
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

test('it starts in the performance view, with the track list showing', () => {
  const l = new Layout(storage())
  expect(l.view.mode).toBe('performance')
  expect(l.libraryShown()).toBe(true)
})

test('pressing the browse knob brings up the long list, and pressing it again goes back', () => {
  const l = new Layout(storage())
  l.show('waves')
  l.toggleBrowse()
  expect(l.view.mode).toBe('browse')
  l.toggleBrowse()
  expect(l.view.mode).toBe('waves')
})

test('the library folds away in one view without leaving the others', () => {
  const l = new Layout(storage())
  l.setLibraryShown(false)
  expect(l.libraryShown()).toBe(false)
  l.show('waves')
  expect(l.libraryShown()).toBe(true)
  l.show('performance')
  expect(l.libraryShown()).toBe(false)
  // Any library tab brings it back.
  l.clickSource('playlists')
  expect(l.libraryShown()).toBe(true)
  expect(l.view.source).toBe('playlists')
})

test('the browse view always opens with its list', () => {
  const l = new Layout(storage())
  l.show('browse')
  l.setLibraryShown(false)
  l.show('performance')
  l.show('browse')
  expect(l.libraryShown()).toBe(true)
})

test('clicking the open library tab folds its tree, and clicking again brings it back', () => {
  const l = new Layout(storage())
  l.clickSource('playlists')
  expect([l.view.source, l.view.tree]).toEqual(['playlists', true])
  l.clickSource('playlists')
  expect([l.view.source, l.view.tree]).toEqual(['playlists', false])
  l.clickSource('playlists')
  expect(l.view.tree).toBe(true)
  // Another tab always opens with its tree.
  l.clickSource('playlists')
  l.clickSource('collection')
  expect([l.view.source, l.view.tree]).toEqual(['collection', true])
})

test('each view keeps its own size', () => {
  const l = new Layout(storage())
  const was = l.view.tops.waves
  l.setTop(0.5)
  expect(l.view.tops.performance).toBe(0.5)
  expect(l.view.tops.waves).toBe(was)
})

test('the layout is remembered, and nonsense is ignored', () => {
  const s = storage()
  const l = new Layout(s)
  l.show('waves')
  l.setTop(5)
  l.clickSource('rekordbox')
  l.setLibraryShown(false)
  expect(new Layout(s).view).toEqual(l.view)
  expect(l.view.tops.waves).toBe(0.85)
  const usual = new Layout(storage()).view
  const bad = '{"mode":"gone","tops":{"waves":"x"},"folded":3,"source":"tape"}'
  expect(new Layout(storage(bad)).view).toEqual(usual)
  expect(new Layout(storage('{')).view).toEqual(usual)
  expect(new Layout(storage('null')).view).toEqual(usual)
})

test('a layout saved by an older version keeps its deck panels', () => {
  const arrangement = { ...DEFAULT_ARRANGEMENT, hidden: ['pads-a'] }
  const l = new Layout(storage(JSON.stringify({ tab: 'both', split: 0.5, arrangement })))
  expect(l.view.mode).toBe('performance')
  expect(l.view.arrangement.hidden).toEqual(['pads-a'])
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

test('the mixer starts up the middle, with every panel showing', () => {
  const { arrangement } = new Layout(storage()).view
  expect(arrangement.columns[1]).toEqual(['mixer'])
  expect(arrangement.hidden).toEqual([])
})

test('dragging one panel onto another swaps them, and it is remembered', () => {
  const s = storage()
  const l = new Layout(s)
  l.swap('mixer', 'pads-a')
  expect(l.view.arrangement.columns).toEqual([
    ['deck-a', 'mixer'],
    ['pads-a'],
    ['deck-b', 'pads-b']
  ])
  expect(new Layout(s).view.arrangement.columns[1]).toEqual(['pads-a'])
})

test('a locked layout does not move or resize, but panels can still be shown', () => {
  const l = new Layout(storage())
  l.setLocked(true)
  l.swap('mixer', 'pads-a')
  l.setWidths([3, 1, 1])
  l.setSizes({ 'deck-a': 3 })
  expect(l.view.arrangement.columns).toEqual(DEFAULT_ARRANGEMENT.columns)
  expect(l.view.arrangement.widths).toEqual(DEFAULT_ARRANGEMENT.widths)
  expect(l.view.arrangement.sizes['deck-a']).toBe(DEFAULT_ARRANGEMENT.sizes['deck-a'])
  l.toggleHidden('pads-a')
  expect(l.view.arrangement.hidden).toEqual(['pads-a'])
})

test('no panel can be dragged down to nothing', () => {
  const l = new Layout(storage())
  l.setWidths([0, 9, -2])
  const [left, middle, right] = l.view.arrangement.widths
  expect([left, right]).toEqual([0.3, 0.3])
  expect(middle).toBeCloseTo(4)
})

test('putting the panels back keeps the lock', () => {
  const l = new Layout(storage())
  l.swap('mixer', 'deck-b')
  l.toggleHidden('pads-b')
  l.setLocked(true)
  l.resetArrangement()
  expect(l.view.arrangement).toEqual({ ...DEFAULT_ARRANGEMENT, locked: true })
})

test('a saved arrangement that is missing a panel is not used', () => {
  const broken = JSON.stringify({
    tab: 'controller',
    split: 0.5,
    arrangement: { columns: [['deck-a'], ['mixer'], ['deck-b']], widths: [1, 1, 1] }
  })
  expect(new Layout(storage(broken)).view.arrangement).toEqual(DEFAULT_ARRANGEMENT)
})

test('with mirroring on, sizing one side sizes the other the same', () => {
  const l = new Layout(storage())
  expect(l.view.arrangement.mirror).toBe(true)
  // Widening the left column widens the right one too; the mixer gives up the room.
  l.setWidths([1.3, 0.75, 1.2])
  const [left, middle, right] = l.view.arrangement.widths
  expect([left, right]).toEqual([1.3, 1.3])
  expect(middle).toBeCloseTo(0.65)
  l.setSizes({ 'pads-a': 1.4, 'deck-a': 0.75 })
  expect(l.view.arrangement.sizes['pads-b']).toBe(1.4)
  expect(l.view.arrangement.sizes['deck-b']).toBe(0.75)
})

test('with mirroring off, each side sizes on its own', () => {
  const l = new Layout(storage())
  l.setMirror(false)
  l.setSizes({ 'pads-a': 1.4 })
  expect(l.view.arrangement.sizes['pads-b']).toBe(1)
  l.setWidths([1.5, 0.55, 1.2])
  expect(l.view.arrangement.widths).toEqual([1.5, 0.55, 1.2])
})

test('turning mirroring back on makes deck B match deck A', () => {
  const l = new Layout(storage())
  l.setMirror(false)
  l.setSizes({ 'pads-b': 2 })
  l.setMirror(true)
  expect(l.view.arrangement.sizes['pads-b']).toBe(l.view.arrangement.sizes['pads-a'])
})

test('an arrangement saved before mirroring existed comes back mirrored', () => {
  const old = { ...DEFAULT_ARRANGEMENT } as Partial<typeof DEFAULT_ARRANGEMENT>
  delete old.mirror
  const s = storage(JSON.stringify({ tab: 'controller', split: 0.5, arrangement: old }))
  expect(new Layout(s).view.arrangement.mirror).toBe(true)
})

test('a mirrored drag keeps following the column being dragged', () => {
  const l = new Layout(storage())
  // Each move during a drag is worked out from where the drag started.
  l.setWidths([1.0, 1.05, 1.2], 0)
  l.setWidths([0.9, 1.15, 1.2], 0)
  const [left, , right] = l.view.arrangement.widths
  expect([left, right]).toEqual([0.9, 0.9])
})
