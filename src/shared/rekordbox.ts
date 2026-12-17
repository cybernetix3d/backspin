// Reading rekordbox's own library export (File > Export Collection in xml format):
// tracks with their hot cues, memory cues and beat grids, and the playlists.
// Only what Backspin uses is kept. The file is only ever read.
import { parseKey } from './key'
import type { HotCue } from './types'
import { TRACK_COLOURS } from './library'

export interface RekordboxTrack {
  /** As rekordbox wrote it, decoded into a path for this computer. */
  path: string
  title: string
  artist: string
  album: string
  genre: string
  year: number | null
  /** See shared/key.ts. */
  key: number | null
  durationSec: number | null
  /** rekordbox's tempo. Null when it has none. */
  bpm: number | null
  /** The beat grid's first beat at or after the start, in seconds. Null without a grid. */
  firstBeatSec: number | null
  /** Where rekordbox's bars start (its red markers), in seconds. Null without a grid. */
  firstBarSec: number | null
  /** True when the grid changes tempo part way, which Backspin cannot follow yet. */
  tempoChanges: boolean
  /** Pads A to H. Saved loops on a pad count as a hot cue at their start. */
  hotCues: (HotCue | null)[]
  /** Memory cues, in seconds, earliest first. */
  memoryCues: number[]
  /** "MP3 320" and the like. */
  format: string
  /** Stars, 0 to 5. */
  rating: number
  /** Its colour tag as an index into TRACK_COLOURS, or null. */
  colour: number | null
}

export interface RekordboxPlaylist {
  name: string
  /** Folders hold other playlists; playlists hold tracks. */
  folder: boolean
  children: RekordboxPlaylist[]
  /** Paths, in playlist order. */
  tracks: string[]
}

export interface RekordboxLibrary {
  tracks: RekordboxTrack[]
  playlists: RekordboxPlaylist[]
}

const PADS = 8

/** "file://localhost/Users/tim/a%20b.mp3" to "/Users/tim/a b.mp3"; "file://localhost/C:/x.mp3" to "C:\x.mp3" on Windows. */
export function locationToPath(location: string, windows: boolean): string {
  let path = location.replace(/^file:\/\/(localhost)?/i, '')
  try {
    path = decodeURIComponent(path)
  } catch {
    // A stray % in a name: use it as written
  }
  if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1)
  if (windows) path = path.replace(/\//g, '\\')
  return path.normalize('NFC')
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function unescape(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code =
        name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    return ENTITIES[name] ?? whole
  })
}

type Attrs = Record<string, string>

function attrs(text: string): Attrs {
  const out: Attrs = {}
  for (const m of text.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    out[m[1]] = unescape(m[3] ?? m[4] ?? '')
  }
  return out
}

const num = (text: string | undefined): number | null => {
  if (text === undefined || text.trim() === '') return null
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

const hex = (
  r: string | undefined,
  g: string | undefined,
  b: string | undefined
): string | null => {
  const parts = [r, g, b].map(num)
  if (parts.some((p) => p === null)) return null
  return (
    '#' +
    parts
      .map((p) =>
        Math.max(0, Math.min(255, Math.round(p as number)))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  )
}

/** rekordbox writes stars as 0, 51, 102, 153, 204 or 255. */
export function rekordboxRating(text: string | undefined): number {
  const n = num(text)
  return n === null ? 0 : Math.max(0, Math.min(5, Math.round(n / 51)))
}

/** rekordbox writes a colour tag as "0xFF007F": the nearest of its eight. */
export function rekordboxColour(text: string | undefined): number | null {
  const m = /^0x([0-9a-f]{6})$/i.exec(text?.trim() ?? '')
  if (m === null) return null
  const rgb = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const want = rgb('#' + m[1])
  let best = 0
  let bestGap = Infinity
  TRACK_COLOURS.forEach((c, i) => {
    const have = rgb(c.hex)
    const gap = have.reduce((sum, v, k) => sum + (v - want[k]) ** 2, 0)
    if (gap < bestGap) {
      bestGap = gap
      best = i
    }
  })
  return best
}

interface TrackParts {
  attrs: Attrs
  tempos: Attrs[]
  marks: Attrs[]
}

function toTrack({ attrs: a, tempos, marks }: TrackParts, windows: boolean): RekordboxTrack {
  const hotCues: (HotCue | null)[] = Array<HotCue | null>(PADS).fill(null)
  const memoryCues: number[] = []
  for (const m of marks) {
    const sec = num(m.Start)
    const pad = num(m.Num)
    if (sec === null || sec < 0 || pad === null) continue
    if (pad < 0) memoryCues.push(sec)
    else if (pad < PADS && hotCues[pad] === null) {
      hotCues[pad] = { sec, color: hex(m.Red, m.Green, m.Blue), name: m.Name ?? '' }
    }
  }
  memoryCues.sort((x, y) => x - y)

  const grid = tempos
    .map((t) => ({ at: num(t.Inizio), bpm: num(t.Bpm), count: num(t.Battito) }))
    .filter(
      (t): t is { at: number; bpm: number; count: number | null } =>
        t.at !== null && t.bpm !== null && t.bpm > 0
    )
  const first = grid[0]
  let firstBeatSec: number | null = null
  let firstBarSec: number | null = null
  if (first !== undefined) {
    const beat = 60 / first.bpm
    firstBeatSec = first.at - Math.floor(first.at / beat + 1e-9) * beat
    // Battito says which beat of the bar this one is, 1 to 4.
    const count = first.count !== null && first.count >= 1 && first.count <= 4 ? first.count : 1
    firstBarSec = first.at - (count - 1) * beat
  }
  const bpm = first?.bpm ?? num(a.AverageBpm)
  const kind = (a.Kind ?? '').replace(/\s*File$/i, '').trim()
  const bitRate = num(a.BitRate)
  const year = num(a.Year)
  const duration = num(a.TotalTime)
  return {
    path: locationToPath(a.Location ?? '', windows),
    title: a.Name ?? '',
    artist: a.Artist ?? '',
    album: a.Album ?? '',
    genre: a.Genre ?? '',
    year: year !== null && year > 0 ? year : null,
    key: a.Tonality ? parseKey(a.Tonality) : null,
    durationSec: duration !== null && duration > 0 ? duration : null,
    bpm: bpm !== null && bpm > 0 ? bpm : null,
    firstBeatSec,
    firstBarSec,
    tempoChanges: grid.some((t) => Math.abs(t.bpm - grid[0].bpm) > 0.01),
    hotCues,
    memoryCues,
    rating: rekordboxRating(a.Rating),
    colour: rekordboxColour(a.Colour),
    format:
      kind === ''
        ? ''
        : `${kind}${bitRate !== null && bitRate > 0 && /mp3|aac|m4a/i.test(kind) ? ` ${bitRate}` : ''}`
  }
}

/** Reads a rekordbox XML export. Throws if the text is not one. */
export function parseRekordboxXml(text: string, windows: boolean): RekordboxLibrary {
  if (!/<DJ_PLAYLISTS[\s>]/.test(text)) throw new Error('Not a rekordbox collection export')
  const tracks: RekordboxTrack[] = []
  const byId = new Map<string, string>()
  const root: RekordboxPlaylist = { name: '', folder: true, children: [], tracks: [] }
  const nodes: RekordboxPlaylist[] = [root]
  const keyTypes: string[] = []
  let section: 'none' | 'collection' | 'playlists' = 'none'
  let track: TrackParts | null = null
  let sawRoot = false

  for (const m of text.matchAll(/<(\/?)([\w:-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
    const closing = m[1] === '/'
    const tag = m[2]
    const selfClosing = m[4] === '/'
    if (tag === 'COLLECTION') {
      section = closing ? 'none' : 'collection'
      continue
    }
    if (tag === 'PLAYLISTS') {
      section = closing ? 'none' : 'playlists'
      continue
    }
    if (section === 'collection') {
      if (tag === 'TRACK') {
        if (closing) {
          if (track !== null) tracks.push(toTrack(track, windows))
          track = null
          continue
        }
        const a = attrs(m[3])
        track = { attrs: a, tempos: [], marks: [] }
        if (a.TrackID !== undefined) byId.set(a.TrackID, locationToPath(a.Location ?? '', windows))
        if (selfClosing) {
          tracks.push(toTrack(track, windows))
          track = null
        }
      } else if (track !== null && tag === 'TEMPO' && !closing) track.tempos.push(attrs(m[3]))
      else if (track !== null && tag === 'POSITION_MARK' && !closing) track.marks.push(attrs(m[3]))
    } else if (section === 'playlists') {
      if (tag === 'NODE') {
        if (closing) {
          if (nodes.length > 1) nodes.pop()
          keyTypes.pop()
          continue
        }
        const a = attrs(m[3])
        const folder = a.Type === '0'
        // The outermost folder is rekordbox's own "ROOT": its contents become the top level.
        if (!sawRoot && folder) {
          sawRoot = true
          keyTypes.push('0')
          continue
        }
        const node: RekordboxPlaylist = { name: a.Name ?? '', folder, children: [], tracks: [] }
        nodes[nodes.length - 1].children.push(node)
        if (selfClosing) continue
        nodes.push(node)
        keyTypes.push(a.KeyType ?? '0')
      } else if (tag === 'TRACK' && !closing) {
        const key = attrs(m[3]).Key
        if (key === undefined) continue
        // KeyType 1 lists tracks by where the file is; 0 by their number in the collection.
        const path =
          keyTypes[keyTypes.length - 1] === '1' ? locationToPath(key, windows) : byId.get(key)
        if (path !== undefined) nodes[nodes.length - 1].tracks.push(path)
      }
    }
  }
  return { tracks, playlists: root.children }
}
