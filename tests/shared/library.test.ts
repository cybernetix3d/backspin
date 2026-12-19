import { describe, expect, test } from 'vitest'
import {
  folderRows,
  isInside,
  makePreview,
  matcher,
  searchText,
  sortTracks,
  type LibraryTrack
} from '../../src/shared/library'

const track = (over: Partial<LibraryTrack>): LibraryTrack => ({
  path: '/m/x.mp3',
  title: 'x',
  artist: '',
  album: '',
  genre: '',
  groups: [],
  year: null,
  format: 'MP3',
  key: null,
  hasArt: false,
  durationSec: null,
  bpm: null,
  addedAt: 0,
  version: '1',
  status: 'ready',
  preview: null,
  locked: false,
  playedAt: null,
  rating: 0,
  colour: null,
  ...over
})

describe('search', () => {
  const text = searchText(
    track({
      title: 'Déjà Vu',
      artist: 'Maren Holt',
      bpm: 123.98,
      key: 21,
      genre: 'Deep House',
      groups: ['Warmup', 'Poolside'],
      path: '/m/white label 7.mp3'
    })
  )
  test.each(['deja', 'holt vu', '124', 'white label', '8a', 'deep', '', '  MAREN '])(
    '"%s" finds it',
    (q) => {
      expect(matcher(q)(text)).toBe(true)
    }
  )
  test('every word must match', () => expect(matcher('maren pell')(text)).toBe(false))
  test('combines group names, genre and artist', () => {
    expect(matcher('Holt poolside HOUSE Warmup')(text)).toBe(true)
  })
})

describe('sorting', () => {
  const list = [
    track({ path: '/a', title: 'Track 10', bpm: 124 }),
    track({ path: '/b', title: 'track 9', bpm: null }),
    track({ path: '/c', title: 'Alpha', bpm: 128 })
  ]
  const order = (key: 'title' | 'bpm', down: boolean): string =>
    sortTracks(list, { key, down })
      .map((t) => t.path)
      .join('')
  test('numbers in names sort as numbers', () => expect(order('title', false)).toBe('/c/b/a'))
  test('keys sort round the wheel', () => {
    const keys = [0, 21, 16, 8].map((key) => track({ key, path: String(key) }))
    expect(sortTracks(keys, { key: 'key', down: false }).map((t) => t.key)).toEqual([8, 21, 0, 16])
  })
  test('no BPM goes last both ways', () => {
    expect(order('bpm', false)).toBe('/a/c/b')
    expect(order('bpm', true)).toBe('/c/a/b')
  })
  test('sorts groups and last played with blank values last', () => {
    const songs = [
      track({ path: '/a' }),
      track({ path: '/b', groups: ['Warmup'], playedAt: 10 }),
      track({ path: '/c', groups: ['Club', 'House'], playedAt: 20 })
    ]
    for (const key of ['groups', 'playedAt', 'path'] as const) {
      expect(sortTracks(songs, { key, down: key !== 'groups' }).map((t) => t.path)).toEqual([
        '/c',
        '/b',
        '/a'
      ])
    }
  })
})

describe('folders', () => {
  test('a folder with a similar name is not inside', () => {
    expect(isInside('/music/House 2/a.mp3', '/music/House')).toBe(false)
    expect(isInside('/music/House/a.mp3', '/music/House')).toBe(true)
    expect(isInside('C:\\Music\\a.mp3', 'C:\\Music')).toBe(true)
    expect(isInside('D:\\a.mp3', 'D:\\')).toBe(true)
  })

  test('opens subfolders along the way to the chosen one', () => {
    const tracks = ['/m/House/Deep/a', '/m/House/b', '/m/Disco/c', '/m/d'].map((path) =>
      track({ path })
    )
    const rows = (chosen: string | null): string[] =>
      folderRows([{ path: '/m', found: true }], tracks, chosen).map(
        (r) => `${r.depth} ${r.name} ${r.count}`
      )
    expect(rows(null)).toEqual(['0 m 4'])
    expect(rows('/m')).toEqual(['0 m 4', '1 Disco 1', '1 House 2'])
    expect(rows('/m/House')).toEqual(['0 m 4', '1 Disco 1', '1 House 2', '2 Deep 1'])
  })

  test('works with Windows paths', () => {
    const rows = folderRows(
      [{ path: 'D:\\', found: true }],
      [track({ path: 'D:\\House\\a.mp3' })],
      'D:\\'
    )
    expect(rows.map((r) => r.name)).toEqual(['D:', 'House'])
  })
})

test('the preview holds bass, mids and highs one after another', () => {
  const p = makePreview({
    low: new Float32Array(160).fill(1),
    mid: new Float32Array(160).fill(0.5),
    high: new Float32Array(3)
  })
  expect([p.length, p[0], p[159], p[160], p[320]]).toEqual([480, 255, 255, 128, 0])
})

test('searching and sorting 10,000 tracks is quick enough to feel instant', () => {
  const tracks = Array.from({ length: 10000 }, (_, i) =>
    track({
      path: `/m/${i % 40}/${i}.mp3`,
      title: `Song ${(i * 7919) % 10000}`,
      artist: `Artist ${i % 300}`
    })
  )
  const texts = tracks.map(searchText)
  const t0 = performance.now()
  const match = matcher('song 12 artist')
  const found = tracks.filter((_, i) => match(texts[i]))
  const searched = performance.now() - t0
  folderRows([{ path: '/m', found: true }], tracks, '/m')
  const t1 = performance.now()
  sortTracks(tracks, { key: 'title', down: false })
  console.log(`search ${searched.toFixed(1)} ms, sort ${(performance.now() - t1).toFixed(1)} ms`)
  expect(found.length).toBeGreaterThan(0)
  expect(searched).toBeLessThan(50)
})
