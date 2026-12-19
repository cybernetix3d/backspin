import { mkdir, mkdtemp, rename, rm, utimes, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { Library, type Tags } from '../../src/main/library'
import type { LibraryChange, LibraryTrack } from '../../src/shared/library'
import type { RekordboxTrack } from '../../src/shared/rekordbox'

let dir = ''
let music = ''
let changes: LibraryChange[] = []
let read: string[] = []
const open: Library[] = []

function make(tags: (path: string) => Tags = () => ({})): Library {
  const library = new Library(
    join(dir, 'library.db'),
    async (p) => {
      read.push(p)
      return tags(p)
    },
    (c) => changes.push(c)
  )
  open.push(library)
  return library
}
const names = (l: Library): string[] =>
  l
    .contents()
    .tracks.map((t) => t.title)
    .sort()

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'backspin-'))
  music = join(dir, 'music')
  await mkdir(join(music, 'House'), { recursive: true })
  await writeFile(join(music, 'one.mp3'), 'a')
  await writeFile(join(music, 'House', 'two.FLAC'), 'b')
  await writeFile(join(music, 'cover.jpg'), 'c')
  await writeFile(join(music, '._one.mp3'), 'd')
  changes = []
  read = []
})
afterEach(async () => {
  open.splice(0).forEach((l) => l.close())
  await rm(dir, { recursive: true })
})

const ready = {
  status: 'ready',
  bpm: 128,
  key: 21,
  durationSec: 200,
  preview: new Uint8Array([1, 2])
} as const

describe('library', () => {
  test('finds music in subfolders and ignores everything else', async () => {
    const l = make()
    await l.add([music])
    expect(names(l)).toEqual(['one', 'two'])
    expect(changes[0].folders).toEqual([{ path: music, found: true }])
    expect(changes.some((c) => c.scanning === true)).toBe(true)
  })

  test('uses tags when there are any, and the file name when there are not', async () => {
    const l = make((p) =>
      p.endsWith('one.mp3') ? { title: ' Copper Sun ', artist: 'Dalia Reyes' } : {}
    )
    await l.add([music])
    expect(names(l)).toEqual(['Copper Sun', 'two'])
  })

  test('a file whose tags cannot be read is still listed', async () => {
    const l = make(() => {
      throw new Error('bad tags')
    })
    await l.add([music])
    expect(names(l)).toEqual(['one', 'two'])
  })

  test('remembers analysis after a restart, without reading the files again', async () => {
    const a = make()
    await a.add([music])
    const t = a.contents().tracks[0]
    expect(a.saveAnalysis(t.path, t.version, ready)).toBe(true)
    read = []
    const b = make()
    await b.scan()
    const again = b.contents().tracks.find((x) => x.path === t.path)
    expect(again).toMatchObject({ bpm: 128, durationSec: 200, status: 'ready' })
    expect([...(again?.preview ?? [])]).toEqual([1, 2])
    expect(read).toEqual([])
  })

  test('a changed file is analysed again, and late results for the old one are refused', async () => {
    const l = make()
    await l.add([music])
    const path = join(music, 'one.mp3')
    const old = l.contents().tracks.find((t) => t.path === path)
    l.saveAnalysis(path, old?.version ?? '', ready)
    await writeFile(path, 'a longer file')
    await utimes(path, new Date(), new Date(Date.now() + 5000))
    await l.scan()
    expect(l.contents().tracks.find((t) => t.path === path)).toMatchObject({
      status: 'new',
      bpm: null
    })
    expect(l.saveAnalysis(path, old?.version ?? '', ready)).toBe(false)
  })

  test('deleted files leave the list', async () => {
    const l = make()
    await l.add([music])
    await rm(join(music, 'one.mp3'))
    await l.scan()
    expect(names(l)).toEqual(['two'])
  })

  test('an unplugged drive keeps its tracks and is marked, until it comes back', async () => {
    const l = make()
    await l.add([music])
    await rename(music, music + '-away')
    await l.scan()
    expect(names(l)).toEqual(['one', 'two'])
    expect(l.contents().folders).toEqual([{ path: music, found: false }])
    await rename(music + '-away', music)
    await l.scan()
    expect(l.contents().folders).toEqual([{ path: music, found: true }])
  })

  test('removing a folder keeps tracks that another added folder still covers', async () => {
    const l = make()
    await l.add([music, join(music, 'House')])
    l.remove(music)
    expect(names(l)).toEqual(['two'])
    l.remove(join(music, 'House'))
    expect(l.contents()).toEqual({ folders: [], tracks: [], playlists: [], missing: [] })
  })

  test('a key in the tags wins over the one worked out, and covers are kept apart', async () => {
    const art = new Uint8Array([9, 9])
    const l = make((p) =>
      p.endsWith('one.mp3') ? { key: 3, art, genre: 'House', year: 2021, format: 'MP3 320' } : {}
    )
    await l.add([music])
    const [one, two] = ['one.mp3', join('House', 'two.FLAC')].map((f) => join(music, f))
    for (const t of l.contents().tracks) l.saveAnalysis(t.path, t.version, ready)
    const found = new Map(l.contents().tracks.map((t) => [t.path, t]))
    expect(found.get(one)).toMatchObject({
      key: 3,
      hasArt: true,
      genre: 'House',
      year: 2021,
      format: 'MP3 320'
    })
    expect(found.get(two)).toMatchObject({ key: 21, hasArt: false, format: 'FLAC' })
    expect([...(l.art(one) ?? [])]).toEqual([9, 9])
    expect(l.art(two)).toBeNull()
  })

  test('a library from before these details existed keeps its folders and reads them again', async () => {
    const old = new DatabaseSync(join(dir, 'library.db'))
    old.exec(
      'CREATE TABLE folders (path TEXT PRIMARY KEY); CREATE TABLE tracks (path TEXT PRIMARY KEY, title TEXT)'
    )
    old.prepare('INSERT INTO folders VALUES (?)').run(music)
    old.prepare("INSERT INTO tracks VALUES (?, 'old')").run(join(music, 'one.mp3'))
    old.close()
    const l = make()
    await l.scan()
    expect(names(l)).toEqual(['one', 'two'])
  })

  test('only folders can be added', async () => {
    const l = make()
    await l.add([join(music, 'one.mp3'), join(dir, 'nowhere')])
    expect(l.contents().folders).toEqual([])
  })
})

describe('rekordbox import', () => {
  const rbTrack = (path: string, over: Partial<RekordboxTrack> = {}): RekordboxTrack => ({
    path,
    title: fileNameOf(path),
    artist: 'rb artist',
    album: '',
    genre: '',
    year: null,
    key: 9,
    durationSec: 300,
    bpm: 126.5,
    firstBeatSec: 0.2,
    firstBarSec: 1.2,
    tempoChanges: false,
    rating: 0,
    colour: null,
    hotCues: [
      { sec: 12, color: '#ff0000', name: 'Intro' },
      null,
      null,
      null,
      null,
      null,
      null,
      null
    ],
    memoryCues: [4],
    format: 'MP3 320',
    ...over
  })
  const fileNameOf = (p: string): string => p.split(/[\\/]/).pop() ?? p

  test('brings in playlists, cues and tempo; keeps missing tracks; adds loose files', async () => {
    const l = make()
    await l.add([music])
    const elsewhere = join(dir, 'elsewhere')
    await mkdir(elsewhere)
    await writeFile(join(elsewhere, 'three.mp3'), 'e')
    const one = join(music, 'one.mp3')
    const three = join(elsewhere, 'three.mp3')
    const gone = join(dir, 'nowhere', 'four.mp3')
    const result = await l.importRekordbox({
      tracks: [rbTrack(one.toUpperCase()), rbTrack(three), rbTrack(gone)],
      playlists: [
        {
          name: 'Sets',
          folder: true,
          tracks: [],
          children: [
            {
              name: 'Winter',
              folder: false,
              children: [],
              tracks: [gone, one.toUpperCase(), three]
            }
          ]
        }
      ]
    })
    expect(result).toMatchObject({ tracks: 3, found: 2, playlists: 1, hotCues: 3 })
    await l.scan()
    const c = l.contents()
    // The same file spelt in capitals is matched to the library's own path.
    const winter = c.playlists.find((p) => p.name === 'Winter')
    expect(winter?.tracks).toEqual([gone, one, three])
    expect(c.playlists.find((p) => p.name === 'Sets')?.folder).toBe(true)
    expect(winter?.parent).toBe(c.playlists.find((p) => p.name === 'Sets')?.id)
    // rekordbox's tempo and key win over the library's own.
    expect(c.tracks.find((t) => t.path === one)).toMatchObject({ bpm: 126.5, key: 9 })
    // A file in none of the folders is added on its own.
    expect(c.tracks.some((t) => t.path === three)).toBe(true)
    expect(c.missing.map((t) => [t.path, t.status])).toEqual([[gone, 'missing']])
    expect(l.rekordboxCues(one)).toEqual({
      bpm: 126.5,
      firstBeatSec: 0.2,
      firstBarSec: 1.2,
      hotCues: rbTrack(one).hotCues,
      memoryCues: [4]
    })
    // Removing the folder keeps the loose file.
    l.remove(music)
    expect(l.contents().tracks.map((t) => t.path)).toEqual([three])
  })

  test('a second import replaces the first one, and survives restarting', async () => {
    const l = make()
    await l.add([music])
    const one = join(music, 'one.mp3')
    await l.importRekordbox({
      tracks: [rbTrack(one)],
      playlists: [{ name: 'Old', folder: false, children: [], tracks: [one] }]
    })
    await l.importRekordbox({
      tracks: [rbTrack(one, { bpm: 100 })],
      playlists: [{ name: 'New', folder: false, children: [], tracks: [one] }]
    })
    l.close()
    open.splice(open.indexOf(l), 1)
    const again = make()
    expect(again.contents().playlists.map((p) => p.name)).toEqual(['New'])
    expect(again.rekordboxCues(one)?.bpm).toBe(100)
  })
})

describe('own playlists', () => {
  const lists = (l: Library): { name: string; source: string; tracks: string[] }[] =>
    l.contents().playlists.map(({ name, source, tracks }) => ({ name, source, tracks }))

  test('are made, filled in order, renamed and deleted, and survive restarting', async () => {
    const l = make()
    await l.add([music])
    const one = join(music, 'one.mp3')
    const two = join(music, 'House', 'two.FLAC')
    const id = l.createPlaylist('  Warm up  ', [two])
    expect(l.addToPlaylist(id, [one, two])).toBe(1)
    const other = l.createPlaylist('')
    expect(lists(l)).toEqual([
      { name: 'Warm up', source: 'own', tracks: [two, one] },
      { name: 'Untitled playlist', source: 'own', tracks: [] }
    ])
    expect(l.renamePlaylist(id, 'Opening')).toBe(true)
    expect(l.removeFromPlaylist(id, [two])).toBe(1)
    expect(l.addToPlaylist(id, [two])).toBe(1)
    expect(l.deletePlaylist(other)).toBe(true)
    l.close()
    open.splice(open.indexOf(l), 1)
    const again = make()
    expect(lists(again)).toEqual([{ name: 'Opening', source: 'own', tracks: [one, two] }])
    expect(changes.some((c) => c.playlists !== undefined)).toBe(true)
  })

  test('tracks dragged inside a playlist move there; new ones go in at that spot', async () => {
    const l = make()
    await l.add([music])
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((x) => join(music, `${x}.mp3`))
    const id = l.createPlaylist('Set', [a, b, c])
    const order = (): string[] => l.contents().playlists.find((p) => p.id === id)?.tracks ?? []
    expect(l.placeInPlaylist(id, [c], a)).toBe(true)
    expect(order()).toEqual([c, a, b])
    expect(l.placeInPlaylist(id, [c, a], null)).toBe(true)
    expect(order()).toEqual([b, c, a])
    l.placeInPlaylist(id, [d], c)
    expect(order()).toEqual([b, d, c, a])
    // Dropped on itself: nothing changes.
    expect(l.placeInPlaylist(id, [d], d)).toBe(false)
    expect(order()).toEqual([b, d, c, a])
    l.close()
    open.splice(open.indexOf(l), 1)
    expect(make().contents().playlists[0].tracks).toEqual([b, d, c, a])
  })

  test('come before imported ones, which cannot be changed but can be copied', async () => {
    const l = make()
    await l.add([music])
    const one = join(music, 'one.mp3')
    await l.importRekordbox({
      tracks: [],
      playlists: [{ name: 'Imported', folder: false, children: [], tracks: [one] }]
    })
    const mine = l.createPlaylist('Mine')
    const imported = l.contents().playlists.find((p) => p.name === 'Imported')?.id ?? -1
    expect(l.renamePlaylist(imported, 'No')).toBe(false)
    expect(l.addToPlaylist(imported, [one])).toBe(0)
    expect(l.removeFromPlaylist(imported, [one])).toBe(0)
    expect(l.deletePlaylist(imported)).toBe(false)
    expect(l.placeInPlaylist(imported, [one], null)).toBe(false)
    const copy = l.copyPlaylist(imported)
    expect(copy).not.toBeNull()
    expect(lists(l)).toEqual([
      { name: 'Mine', source: 'own', tracks: [] },
      { name: 'Imported', source: 'own', tracks: [one] },
      { name: 'Imported', source: 'rekordbox', tracks: [one] }
    ])
    // A new import replaces only the imported ones.
    await l.importRekordbox({ tracks: [], playlists: [] })
    expect(lists(l).map((p) => p.name)).toEqual(['Mine', 'Imported'])
    expect(l.contents().playlists.map((p) => p.id)).toEqual([mine, copy])
  })
})

describe('tempo set in Backspin, and locking', () => {
  test('a grid set in Backspin wins over the one found and rekordbox one', async () => {
    const l = make()
    await l.add([music])
    const one = join(music, 'one.mp3')
    const t = l.contents().tracks.find((x) => x.path === one)
    l.saveAnalysis(one, t?.version ?? '', ready)
    expect(l.setGrid(one, { bpm: 64, firstBeatSec: 0.5, firstBarSec: 0.5 }, 5)).toBe(true)
    expect(l.contents().tracks.find((x) => x.path === one)).toMatchObject({ bpm: 64, key: 5 })
    expect(l.ownGrid(one)).toEqual({ bpm: 64, firstBeatSec: 0.5, firstBarSec: 0.5 })
    // Forgetting it goes back to what was found. The key set stays until changed.
    l.setGrid(one, null)
    expect(l.ownGrid(one)).toBeNull()
    expect(l.contents().tracks.find((x) => x.path === one)).toMatchObject({ bpm: 128, key: 5 })
    expect(l.setGrid(join(music, 'nope.mp3'), { bpm: 1, firstBeatSec: 0, firstBarSec: 0 })).toBe(
      false
    )
  })

  test('a locked track is never analysed again, not even after the file or rekordbox changes', async () => {
    const l = make()
    await l.add([music])
    const one = join(music, 'one.mp3')
    const old = l.contents().tracks.find((x) => x.path === one)
    l.saveAnalysis(one, old?.version ?? '', ready)
    l.setLocked([one], true)
    const locked = (): unknown => l.contents().tracks.find((x) => x.path === one)
    expect(locked()).toMatchObject({ locked: true, bpm: 128, key: 21 })
    // Re-analysis is refused.
    expect(l.setGrid(one, { bpm: 90, firstBeatSec: 0, firstBarSec: 0 })).toBe(false)
    // A changed file is read again, but keeps its tempo and key.
    await writeFile(one, 'a longer file')
    await utimes(one, new Date(), new Date(Date.now() + 5000))
    await l.scan()
    const changed = l.contents().tracks.find((x) => x.path === one)
    expect(changed).toMatchObject({ locked: true, bpm: 128, key: 21 })
    l.saveAnalysis(one, changed?.version ?? '', { ...ready, bpm: 140, key: 2 })
    expect(locked()).toMatchObject({ bpm: 128, key: 21 })
    // So does a rekordbox import that says otherwise.
    await l.importRekordbox({
      tracks: [
        {
          path: one,
          title: 'one',
          artist: '',
          album: '',
          genre: '',
          year: null,
          key: 9,
          durationSec: 300,
          bpm: 100,
          firstBeatSec: 0,
          firstBarSec: 0,
          tempoChanges: false,
          hotCues: [],
          memoryCues: [],
          format: 'MP3',
          rating: 0,
          colour: null
        }
      ],
      playlists: []
    })
    expect(locked()).toMatchObject({ bpm: 128, key: 21 })
    // Unlocked, rekordbox's tempo shows again and re-analysis is allowed.
    l.setLocked([one], false)
    expect(locked()).toMatchObject({ locked: false, bpm: 100, key: 9 })
    expect(l.setGrid(one, { bpm: 90, firstBeatSec: 0, firstBarSec: 0 })).toBe(true)
  })

  test('a lock survives a new version of what the library keeps', async () => {
    const l = make()
    await l.add([music])
    const one = join(music, 'one.mp3')
    l.setGrid(one, { bpm: 126, firstBeatSec: 0.1, firstBarSec: 0.1 })
    l.setLocked([one], true)
    l.close()
    open.splice(open.indexOf(l), 1)
    const db = new DatabaseSync(join(dir, 'library.db'))
    db.exec('PRAGMA user_version = 1')
    db.close()
    const again = make()
    await again.scan()
    expect(again.contents().tracks.find((x) => x.path === one)).toMatchObject({
      locked: true,
      bpm: 126
    })
  })
})

describe('played marks and taking tracks out', () => {
  test('played times are kept until cleared', async () => {
    const l = make()
    await l.add([music])
    const one = join(music, 'one.mp3')
    l.setPlayed(one, 1234)
    expect(l.contents().tracks.find((x) => x.path === one)?.playedAt).toBe(1234)
    l.clearPlayed()
    expect(l.contents().tracks.every((x) => x.playedAt === null)).toBe(true)
  })

  test('a track taken out stays out until its folder is added again', async () => {
    const l = make()
    await l.add([music])
    const one = join(music, 'one.mp3')
    const id = l.createPlaylist('Set', [one])
    l.removeTracks([one], true)
    expect(names(l)).toEqual(['two'])
    expect(l.contents().playlists.find((p) => p.id === id)?.tracks).toEqual([])
    await l.scan()
    expect(names(l)).toEqual(['two'])
    await l.add([music])
    expect(names(l)).toEqual(['one', 'two'])
  })
})

describe('genre and groups', () => {
  test('bulk edits survive a restart and rescan, and the file genre can be restored', async () => {
    const l = make(() => ({ genre: 'Disco' }))
    await l.add([music])
    const paths = l.contents().tracks.map((t) => t.path)
    const [one, two] = paths
    l.setTags([one], { addGroups: ['Warmup'], rating: 4 })
    l.setTags(paths, { genre: ' House, house ; Funk ', addGroups: ['Peak', ' peak ', ''] })
    expect(changes.at(-1)?.tracks).toMatchObject([
      { path: one, genre: 'House, Funk', groups: ['Warmup', 'Peak'], rating: 4 },
      { path: two, genre: 'House, Funk', groups: ['Peak'] }
    ])
    await writeFile(one, 'new file contents')
    const reopened = make(() => ({ genre: 'Electro' }))
    await reopened.scan()
    const find = (path: string): LibraryTrack | undefined =>
      reopened.contents().tracks.find((t) => t.path === path)
    expect(find(one)).toMatchObject({ genre: 'House, Funk', groups: ['Warmup', 'Peak'] })
    reopened.setTags(paths, { removeGroups: ['PEAK'], genre: '' })
    expect(find(one)).toMatchObject({ genre: '', groups: ['Warmup'], rating: 4 })
    expect(find(two)).toMatchObject({ genre: '', groups: [] })
    reopened.setTags(paths, { removeGroups: null, genre: null })
    expect(find(one)).toMatchObject({ genre: 'Electro', groups: [], rating: 4 })
    expect(find(two)).toMatchObject({ genre: 'Disco', groups: [] })
  })
})

describe('stars and colour tags', () => {
  test("rekordbox's come in, Backspin's win, and a re-import does not undo them", async () => {
    const l = make()
    await l.add([music])
    const one = join(music, 'one.mp3')
    const two = join(music, 'House', 'two.FLAC')
    const rb = (
      rating: number,
      colour: number | null
    ): Parameters<typeof l.importRekordbox>[0] => ({
      tracks: [
        {
          path: one,
          title: 'one',
          artist: '',
          album: '',
          genre: '',
          year: null,
          key: null,
          durationSec: null,
          bpm: null,
          firstBeatSec: null,
          firstBarSec: null,
          tempoChanges: false,
          hotCues: [],
          memoryCues: [],
          format: '',
          rating,
          colour
        }
      ],
      playlists: []
    })
    await l.importRekordbox(rb(4, 2))
    const tags = (p: string): unknown => {
      const t = l.contents().tracks.find((x) => x.path === p)
      return { rating: t?.rating, colour: t?.colour }
    }
    expect(tags(one)).toEqual({ rating: 4, colour: 2 })
    expect(tags(two)).toEqual({ rating: 0, colour: null })
    l.setTags([one, two], { rating: 2 })
    expect(tags(one)).toEqual({ rating: 2, colour: 2 })
    l.setTags([one], { colour: null })
    expect(tags(one)).toEqual({ rating: 2, colour: null })
    await l.importRekordbox(rb(5, 6))
    expect(tags(one)).toEqual({ rating: 2, colour: null })
    l.setTags([two], { rating: 99, colour: 42 })
    expect(tags(two)).toEqual({ rating: 5, colour: null })
  })
})
