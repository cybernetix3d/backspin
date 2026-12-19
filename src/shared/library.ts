// What the library knows about a track, and how the list is searched and sorted.

import { keyName, wheelName, wheelOrder } from './key'
import type { HotCue } from './types'

export type TrackStatus =
  /** Not analysed yet, or the file has changed since. */
  | 'new'
  | 'ready'
  | 'unreadable'
  | 'too-long'
  /** In a rekordbox playlist, but the file is not on this computer. */
  | 'missing'

export interface LibraryTrack {
  path: string
  title: string
  artist: string
  album: string
  genre: string
  /** User-defined groups, independent of genre and playlist membership. */
  groups: string[]
  year: number | null
  /** Kind of file and quality, such as "MP3 320". */
  format: string
  /** From the file's tags if it has one there, otherwise worked out. See shared/key.ts. */
  key: number | null
  hasArt: boolean
  /** Null until known. */
  durationSec: number | null
  /** Null when not analysed, or when there is no steady beat. */
  bpm: number | null
  /** When the file arrived on this computer, in ms. */
  addedAt: number
  /** Changes whenever the file does, so old analysis is never kept for a new file. */
  version: string
  status: TrackStatus
  /** A tiny waveform: PREVIEW_POINTS of bass, then of mids, then of highs, each 0 to 255. */
  preview: Uint8Array | null
  /** Its tempo, beat grid and key are kept as they are: nothing analyses it again. */
  locked: boolean
  /** When it was last heard through the master for at least half its length, in ms. */
  playedAt: number | null
  /** Stars, 0 to 5. From rekordbox until set in Backspin. */
  rating: number
  /** A colour tag: an index into TRACK_COLOURS, or null for none. */
  colour: number | null
}

/** The colour tags, as in rekordbox, in its order. */
export const TRACK_COLOURS = [
  { name: 'Pink', hex: '#ff007f' },
  { name: 'Red', hex: '#ff0000' },
  { name: 'Orange', hex: '#ffa500' },
  { name: 'Yellow', hex: '#ffff00' },
  { name: 'Green', hex: '#00ff00' },
  { name: 'Aqua', hex: '#25fde9' },
  { name: 'Blue', hex: '#0000ff' },
  { name: 'Purple', hex: '#660099' }
] as const

/** Only change the supplied tags. Group edits keep each track's other groups. */
export interface TrackTags {
  rating?: number
  colour?: number | null
  /** Null restores the file tag. An empty string explicitly removes the genre. */
  genre?: string | null
  addGroups?: string[]
  /** Null clears all groups. */
  removeGroups?: string[] | null
}

/** The metadata reader joins multiple genres with commas. Keep the first spelling. */
export function tagNames(values: readonly string[]): string[] {
  const names = new Map<string, string>()
  for (const value of values) {
    for (const part of value.split(/[,;]/)) {
      const name = part.trim()
      const id = name.toLowerCase()
      if (name && !names.has(id)) names.set(id, name)
    }
  }
  return [...names.values()]
}

/**
 * A tempo and beat grid set in Backspin: worked out again from the right-click menu, typed or
 * tapped in. It wins over rekordbox's and the library's own. `firstBeatSec` is null when only
 * the tempo is known, as when a track is locked before its grid was ever set.
 */
export interface OwnGrid {
  bpm: number
  firstBeatSec: number | null
  firstBarSec: number | null
}

export interface LibraryFolder {
  path: string
  /** False when it cannot be reached, such as an unplugged drive. Its tracks are kept. */
  found: boolean
}

/** A playlist or a folder of them. The list comes parents first, in order. */
export interface Playlist {
  id: number
  parent: number | null
  name: string
  folder: boolean
  /** Where it came from. Imported ones are replaced by the next import. */
  source: 'rekordbox' | 'own'
  /** Paths, in playlist order. A track can be in it more than once. */
  tracks: string[]
}

export interface LibraryContents {
  folders: LibraryFolder[]
  tracks: LibraryTrack[]
  playlists: Playlist[]
  /** Tracks in playlists whose files are not on this computer, from what rekordbox knew. */
  missing: LibraryTrack[]
}

/** Sent to the window as things change. `playlists` and `missing` replace what was there. */
export interface LibraryChange {
  folders?: LibraryFolder[]
  tracks?: LibraryTrack[]
  removed?: string[]
  scanning?: boolean
  playlists?: Playlist[]
  missing?: LibraryTrack[]
}

/** What an import brought in, to tell the user. */
export interface ImportResult {
  tracks: number
  /** Of those, how many files were found on this computer. */
  found: number
  playlists: number
  hotCues: number
  /** Tracks whose tempo changes part way: Backspin uses their first tempo. */
  tempoChanges: number
}

/** What rekordbox knew about a track that the decks use. */
export interface RekordboxCues {
  bpm: number | null
  firstBeatSec: number | null
  firstBarSec: number | null
  hotCues: (HotCue | null)[]
  memoryCues: number[]
}

export interface Analysis {
  status: Exclude<TrackStatus, 'new'>
  durationSec: number | null
  bpm: number | null
  key: number | null
  preview: Uint8Array | null
}

export const PREVIEW_POINTS = 160

export type SortKey =
  | 'title'
  | 'artist'
  | 'bpm'
  | 'key'
  | 'genre'
  | 'groups'
  | 'playedAt'
  | 'path'
  | 'album'
  | 'year'
  | 'format'
  | 'durationSec'
  | 'addedAt'
  | 'rating'
export interface Sort {
  key: SortKey
  down: boolean
}

/** True when `path` is the folder itself or anything inside it. */
export function isInside(path: string, folder: string): boolean {
  if (path === folder) return true
  if (!path.startsWith(folder)) return false
  return /[\\/]$/.test(folder) || /[\\/]/.test(path[folder.length])
}

export function fileName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

function plain(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Everything a search can match, ready to compare against. */
export function searchText(t: LibraryTrack): string {
  const bpm = t.bpm === null ? '' : String(Math.round(t.bpm))
  const key = t.key === null ? '' : `${wheelName(t.key)} ${keyName(t.key)}`
  return plain(
    `${t.title}\n${t.artist}\n${t.album}\n${t.genre}\n${t.groups.join('\n')}\n${t.year ?? ''}\n${key}\n${fileName(t.path)}\n${bpm}`
  )
}

/** Every word has to appear somewhere, in any order. */
export function matcher(query: string): (text: string) => boolean {
  const words = plain(query).split(/\s+/).filter(Boolean)
  return (text) => words.every((w) => text.includes(w))
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** A sorted copy. Tracks with nothing in that column always go last. */
export function sortTracks(tracks: LibraryTrack[], { key, down }: Sort): LibraryTrack[] {
  const way = down ? -1 : 1
  const value = (t: LibraryTrack): string | number | null =>
    key === 'groups' ? t.groups.join(', ') : t[key]
  return [...tracks].sort((a, b) => {
    const x = value(a)
    const y = value(b)
    const emptyX = x === null || x === ''
    const emptyY = y === null || y === ''
    if (emptyX !== emptyY) return emptyX ? 1 : -1
    if (key === 'key' && a.key !== null && b.key !== null && a.key !== b.key) {
      return (wheelOrder(a.key) - wheelOrder(b.key)) * way
    }
    const order =
      typeof x === 'string' && typeof y === 'string'
        ? collator.compare(x, y)
        : Number(x ?? 0) - Number(y ?? 0)
    return order * way || collator.compare(a.title, b.title) || (a.path < b.path ? -1 : 1)
  })
}

export interface FolderRow {
  path: string
  name: string
  depth: number
  count: number
  root: boolean
  found: boolean
}

/**
 * The folder list: every added folder, with the subfolders opened along the way
 * to the chosen one. Counts include everything further down.
 */
export function folderRows(
  folders: LibraryFolder[],
  tracks: LibraryTrack[],
  chosen: string | null
): FolderRow[] {
  const rows: FolderRow[] = []
  const open = (
    path: string,
    inside: LibraryTrack[],
    depth: number,
    folder: LibraryFolder
  ): void => {
    rows.push({
      path,
      name: fileName(path),
      depth,
      count: inside.length,
      root: depth === 0,
      found: folder.found
    })
    if (chosen === null || !isInside(chosen, path)) return
    const children = new Map<string, LibraryTrack[]>()
    const start = /[\\/]$/.test(path) ? path.length : path.length + 1
    for (const t of inside) {
      const end = t.path.slice(start).search(/[\\/]/)
      if (end < 0) continue
      const child = t.path.slice(0, start + end)
      const list = children.get(child)
      if (list === undefined) children.set(child, [t])
      else list.push(t)
    }
    for (const child of [...children.keys()].sort(collator.compare)) {
      open(child, children.get(child) ?? [], depth + 1, folder)
    }
  }
  for (const f of [...folders].sort((a, b) =>
    collator.compare(fileName(a.path), fileName(b.path))
  )) {
    open(
      f.path,
      tracks.filter((t) => isInside(t.path, f.path)),
      0,
      f
    )
  }
  return rows
}

/** Squeezes a waveform into a few bytes for the list. All three must have PREVIEW_POINTS points or fewer. */
export function makePreview(bands: {
  low: Float32Array
  mid: Float32Array
  high: Float32Array
}): Uint8Array {
  const out = new Uint8Array(PREVIEW_POINTS * 3)
  ;[bands.low, bands.mid, bands.high].forEach((band, b) =>
    band.forEach((v, i) => (out[b * PREVIEW_POINTS + i] = Math.round(Math.min(1, v) * 255)))
  )
  return out
}
