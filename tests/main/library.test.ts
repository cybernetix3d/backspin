import { mkdir, mkdtemp, rename, rm, utimes, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { Library, type Tags } from '../../src/main/library'
import type { LibraryChange } from '../../src/shared/library'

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
    expect(l.contents()).toEqual({ folders: [], tracks: [] })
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
