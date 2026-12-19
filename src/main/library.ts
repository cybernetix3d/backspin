// The music library: which folders have been added, what is in them, and what
// analysis found. Kept in one SQLite file, so each track is only analysed once.
// Music files are only ever read.
import { readdir, stat } from 'fs/promises'
import { extname, join, resolve } from 'path'
import { DatabaseSync } from 'node:sqlite'
import {
  fileName,
  isInside,
  tagNames,
  type Analysis,
  type ImportResult,
  type LibraryChange,
  type LibraryContents,
  type LibraryFolder,
  type LibraryTrack,
  type OwnGrid,
  type Playlist,
  type RekordboxCues,
  type TrackStatus,
  type TrackTags,
  TRACK_COLOURS
} from '../shared/library'
import type { RekordboxLibrary, RekordboxPlaylist, RekordboxTrack } from '../shared/rekordbox'
import { AUDIO_EXTENSIONS } from '../shared/types'

export interface Tags {
  title?: string
  artist?: string
  album?: string
  durationSec?: number
  genre?: string
  year?: number
  format?: string
  key?: number
  /** A small JPEG of the cover. */
  art?: Uint8Array
}
export type TagReader = (path: string) => Promise<Tags>

interface FoundFile {
  path: string
  version: string
  addedAt: number
}

const TAG_BATCH = 16
/** Raise this when what is kept about a track changes: everything is then read again. */
const VERSION = 2
/**
 * Everything but the cover itself, which is fetched when it is needed. rekordbox's
 * tempo and key win over Backspin's own, as they may have been corrected there.
 */
const SELECT_TRACKS = `SELECT t.path, title, artist, album, year, format,
  COALESCE(m.ownGenre, t.genre) AS genre, m.groupNames,
  COALESCE(m.key, rb.key, t.key) AS key, durationSec, COALESCE(m.bpm, rb.bpm, t.bpm) AS bpm,
  addedAt, version, status, preview, art IS NOT NULL AS hasArt,
  COALESCE(m.locked, 0) AS locked, m.playedAt AS playedAt,
  COALESCE(m.rating, json_extract(rb.info, '$.rating'), 0) AS rating,
  NULLIF(COALESCE(m.colour, json_extract(rb.info, '$.colour'), -1), -1) AS colour
  FROM tracks t LEFT JOIN rb_tracks rb ON rb.path = t.path
  LEFT JOIN track_marks m ON m.path = t.path`
/** Where the user's own playlists come from, as opposed to imported ones. */
const OWN = 'own'
/** Kept when the tracks table is read again from the files (see VERSION). */
const KEPT_SCHEMA = `
  CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS rb_tracks (
    path TEXT PRIMARY KEY,
    bpm REAL,
    key INTEGER,
    info TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS playlists (
    id INTEGER PRIMARY KEY,
    parent INTEGER,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    folder INTEGER NOT NULL,
    source TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS playlist_tracks (
    playlist INTEGER NOT NULL,
    position INTEGER NOT NULL,
    path TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS playlist_tracks_by_playlist ON playlist_tracks (playlist, position);
  CREATE TABLE IF NOT EXISTS track_marks (
    path TEXT PRIMARY KEY,
    locked INTEGER NOT NULL DEFAULT 0,
    bpm REAL,
    firstBeatSec REAL,
    firstBarSec REAL,
    key INTEGER,
    playedAt REAL
  );
  CREATE TABLE IF NOT EXISTS hidden (path TEXT PRIMARY KEY);
`
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS folders (path TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS tracks (
    path TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    album TEXT NOT NULL,
    genre TEXT NOT NULL,
    year INTEGER,
    format TEXT NOT NULL,
    key INTEGER,
    durationSec REAL,
    bpm REAL,
    addedAt REAL NOT NULL,
    version TEXT NOT NULL,
    status TEXT NOT NULL,
    preview BLOB,
    art BLOB
  );
`

type Row = Record<string, unknown>

function toTrack(row: Row): LibraryTrack {
  return {
    path: String(row.path),
    title: String(row.title),
    artist: String(row.artist),
    album: String(row.album),
    genre: String(row.genre),
    groups: tagNames([String(row.groupNames ?? '')]),
    year: row.year as number | null,
    format: String(row.format),
    key: row.key as number | null,
    hasArt: row.hasArt === 1,
    durationSec: row.durationSec as number | null,
    bpm: row.bpm as number | null,
    addedAt: Number(row.addedAt),
    version: String(row.version),
    status: row.status as TrackStatus,
    preview: row.preview as Uint8Array | null,
    locked: row.locked === 1,
    playedAt: row.playedAt === null || row.playedAt === undefined ? null : Number(row.playedAt),
    rating: Number(row.rating ?? 0),
    colour: row.colour === null || row.colour === undefined ? null : Number(row.colour)
  }
}

/** The file as a scan would see it, or null if it is not there. */
async function found1(path: string): Promise<FoundFile | null> {
  try {
    const s = await stat(path)
    if (!s.isFile()) return null
    return {
      path,
      version: `${s.size}-${Math.round(s.mtimeMs)}`,
      addedAt: s.birthtimeMs || s.mtimeMs
    }
  } catch {
    return null
  }
}

/** A playlist's name, tidied. Never empty. */
function playlistName(name: string): string {
  return name.trim().slice(0, 200) || 'Untitled playlist'
}

export function isAudioPath(path: string): boolean {
  return AUDIO_EXTENSIONS.includes(extname(path).slice(1).toLowerCase())
}

export class Library {
  private readonly db: DatabaseSync
  private readonly missing = new Set<string>()
  /** Scans run one after another. */
  private queue: Promise<void> = Promise.resolve()
  private waiting = 0

  constructor(
    file: string,
    private readonly readTags: TagReader,
    private readonly changed: (change: LibraryChange) => void
  ) {
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;')
    const was = this.db.prepare('PRAGMA user_version').get()?.user_version
    if (was !== VERSION)
      this.db.exec(`DROP TABLE IF EXISTS tracks; PRAGMA user_version = ${VERSION};`)
    this.db.exec(SCHEMA)
    this.db.exec(KEPT_SCHEMA)
    // Added after the first libraries were made. A colour of -1 is "none, set in Backspin".
    const marks = this.db
      .prepare('PRAGMA table_info(track_marks)')
      .all()
      .map((r) => r.name)
    if (!marks.includes('rating')) this.db.exec('ALTER TABLE track_marks ADD COLUMN rating INTEGER')
    if (!marks.includes('colour')) this.db.exec('ALTER TABLE track_marks ADD COLUMN colour INTEGER')
    if (!marks.includes('ownGenre'))
      this.db.exec('ALTER TABLE track_marks ADD COLUMN ownGenre TEXT')
    if (!marks.includes('groupNames'))
      this.db.exec('ALTER TABLE track_marks ADD COLUMN groupNames TEXT')
  }

  contents(): LibraryContents {
    return {
      folders: this.folders(),
      tracks: this.db.prepare(SELECT_TRACKS).all().map(toTrack),
      playlists: this.playlists(),
      missing: this.missingTracks()
    }
  }

  /** The cover of a track as a small JPEG. */
  art(path: string): Uint8Array | null {
    return (
      (this.db.prepare('SELECT art FROM tracks WHERE path = ?').get(path)
        ?.art as Uint8Array | null) ?? null
    )
  }

  private folders(): LibraryFolder[] {
    return this.db
      .prepare('SELECT path FROM folders')
      .all()
      .map((r) => ({ path: String(r.path), found: !this.missing.has(String(r.path)) }))
  }

  /** Adds folders and reads what is in them. Anything that is not a folder is ignored. */
  async add(paths: string[]): Promise<void> {
    const added: string[] = []
    for (const raw of paths) {
      const path = resolve(raw)
      const isFolder = await stat(path).then(
        (s) => s.isDirectory(),
        () => false
      )
      if (!isFolder) continue
      this.db.prepare('INSERT OR IGNORE INTO folders (path) VALUES (?)').run(path)
      // Adding a folder again brings back the tracks in it that were taken out of the library.
      const unhide = this.db.prepare('DELETE FROM hidden WHERE path = ?')
      for (const p of this.hiddenPaths()) if (isInside(p, path)) unhide.run(p)
      added.push(path)
    }
    if (added.length === 0) return
    this.changed({ folders: this.folders() })
    await this.scan(added)
  }

  /** Forgets a folder. The music files are not touched. */
  remove(path: string): void {
    this.db.prepare('DELETE FROM folders WHERE path = ?').run(path)
    this.missing.delete(path)
    const kept = this.folders()
    const loose = new Set(this.looseFiles())
    const gone = this.paths().filter(
      (p) => isInside(p, path) && !kept.some((f) => isInside(p, f.path)) && !loose.has(p)
    )
    this.forget(gone)
    this.changed({ folders: kept, removed: gone })
  }

  /** Looks for new, changed and deleted files, in every folder unless told which. */
  scan(only?: string[]): Promise<void> {
    this.waiting++
    if (this.waiting === 1) this.changed({ scanning: true })
    const run = this.queue.then(async () => {
      for (const folder of only ?? this.folders().map((f) => f.path)) await this.scanFolder(folder)
      if (only === undefined) await this.scanLoose()
    })
    this.queue = run
      .catch(() => undefined)
      .then(() => {
        this.waiting--
        if (this.waiting === 0) this.changed({ scanning: false })
      })
    return run
  }

  /** Returns false if the file changed or was removed since it was read. */
  saveAnalysis(path: string, version: string, a: Analysis): boolean {
    const done = this.db
      .prepare(
        `UPDATE tracks SET status = ?, bpm = ?, key = COALESCE(key, ?), preview = ?, durationSec = COALESCE(?, durationSec)
         WHERE path = ? AND version = ?`
      )
      .run(a.status, a.bpm, a.key, a.preview, a.durationSec, path, version)
    if (Number(done.changes) === 0) return false
    // A locked track that had no tempo yet keeps the first one found, whatever comes later.
    this.db
      .prepare(
        'UPDATE track_marks SET bpm = COALESCE(bpm, ?), key = COALESCE(key, ?) WHERE path = ? AND locked = 1'
      )
      .run(a.bpm, a.key, path)
    const row = this.db.prepare(`${SELECT_TRACKS} WHERE t.path = ?`).get(path)
    if (row !== undefined) this.changed({ tracks: [toTrack(row)] })
    return true
  }

  /** True for files in the library, so the window can only act on those. */
  has(path: string): boolean {
    return this.db.prepare('SELECT 1 FROM tracks WHERE path = ?').get(path) !== undefined
  }

  // ---- tempo and beat grid set in Backspin ----

  ownGrid(path: string): OwnGrid | null {
    const row = this.db
      .prepare('SELECT bpm, firstBeatSec, firstBarSec FROM track_marks WHERE path = ?')
      .get(path)
    if (row === undefined || row.bpm === null) return null
    return {
      bpm: Number(row.bpm),
      firstBeatSec: row.firstBeatSec === null ? null : Number(row.firstBeatSec),
      firstBarSec: row.firstBarSec === null ? null : Number(row.firstBarSec)
    }
  }

  /**
   * Keeps a tempo and grid worked out or set in Backspin, or forgets it for null. The key is
   * changed too unless it is left out. Refused for locked tracks and ones not in the library.
   */
  setGrid(path: string, grid: OwnGrid | null, key?: number | null): boolean {
    if (!this.has(path) || this.isLocked(path)) return false
    this.mark(path)
    this.db
      .prepare('UPDATE track_marks SET bpm = ?, firstBeatSec = ?, firstBarSec = ? WHERE path = ?')
      .run(grid?.bpm ?? null, grid?.firstBeatSec ?? null, grid?.firstBarSec ?? null, path)
    if (key !== undefined) {
      this.db.prepare('UPDATE track_marks SET key = ? WHERE path = ?').run(key, path)
    }
    this.emit([path])
    return true
  }

  /**
   * A locked track keeps the tempo and key it shows now, even if rekordbox or a newer version
   * of Backspin would say otherwise. Unlocking lets them through again, unless they were set
   * in Backspin.
   */
  setLocked(paths: string[], locked: boolean): void {
    const known = paths.filter((p) => this.has(p))
    const freeze = this.db.prepare(
      `UPDATE track_marks SET locked = 1,
         bpm = COALESCE(bpm, (SELECT COALESCE(rb.bpm, t.bpm) FROM tracks t
           LEFT JOIN rb_tracks rb ON rb.path = t.path WHERE t.path = track_marks.path)),
         key = COALESCE(key, (SELECT COALESCE(rb.key, t.key) FROM tracks t
           LEFT JOIN rb_tracks rb ON rb.path = t.path WHERE t.path = track_marks.path))
       WHERE path = ?`
    )
    const thaw = this.db.prepare(
      `UPDATE track_marks SET locked = 0,
         bpm = CASE WHEN firstBeatSec IS NULL THEN NULL ELSE bpm END,
         key = CASE WHEN firstBeatSec IS NULL THEN NULL ELSE key END
       WHERE path = ? AND locked = 1`
    )
    this.together(() => {
      for (const p of known) {
        this.mark(p)
        ;(locked ? freeze : thaw).run(p)
      }
    })
    this.emit(known)
  }

  /** Local overrides survive file rescans and never modify the audio files. */
  setTags(paths: string[], tags: TrackTags): void {
    const known = paths.filter((p) => this.has(p))
    const rating =
      typeof tags.rating === 'number' && Number.isFinite(tags.rating)
        ? Math.max(0, Math.min(5, Math.round(tags.rating)))
        : undefined
    const colour =
      tags.colour === null
        ? -1
        : typeof tags.colour === 'number' &&
            Number.isInteger(tags.colour) &&
            tags.colour >= 0 &&
            tags.colour < TRACK_COLOURS.length
          ? tags.colour
          : undefined
    const genre = typeof tags.genre === 'string' ? tagNames([tags.genre]).join(', ') : tags.genre
    const add = tagNames(tags.addGroups ?? [])
    const remove = new Set(tagNames(tags.removeGroups ?? []).map((name) => name.toLowerCase()))
    const editGroups = tags.removeGroups === null || remove.size > 0 || add.length > 0
    if (rating === undefined && colour === undefined && genre === undefined && !editGroups) return
    const setRating = this.db.prepare('UPDATE track_marks SET rating = ? WHERE path = ?')
    const setColour = this.db.prepare('UPDATE track_marks SET colour = ? WHERE path = ?')
    const setGenre = this.db.prepare('UPDATE track_marks SET ownGenre = ? WHERE path = ?')
    const getGroups = this.db.prepare('SELECT groupNames FROM track_marks WHERE path = ?')
    const setGroups = this.db.prepare('UPDATE track_marks SET groupNames = ? WHERE path = ?')
    this.together(() => {
      for (const p of known) {
        this.mark(p)
        if (rating !== undefined) setRating.run(rating, p)
        if (colour !== undefined) setColour.run(colour, p)
        if (genre !== undefined) setGenre.run(genre, p)
        if (editGroups) {
          const before =
            tags.removeGroups === null ? '' : String(getGroups.get(p)?.groupNames ?? '')
          const kept = tagNames([before]).filter((g) => !remove.has(g.toLowerCase()))
          setGroups.run(tagNames([...kept, ...add]).join(', '), p)
        }
      }
    })
    this.emit(known)
  }

  private isLocked(path: string): boolean {
    return (
      this.db.prepare('SELECT 1 FROM track_marks WHERE path = ? AND locked = 1').get(path) !==
      undefined
    )
  }

  /** Makes sure the track has a row of marks. */
  private mark(path: string): void {
    this.db.prepare('INSERT OR IGNORE INTO track_marks (path) VALUES (?)').run(path)
  }

  // ---- played tracks ----

  /** `at` is a time in ms. */
  setPlayed(path: string, at: number): void {
    if (!this.has(path)) return
    this.mark(path)
    this.db.prepare('UPDATE track_marks SET playedAt = ? WHERE path = ?').run(at, path)
    this.emit([path])
  }

  clearPlayed(): void {
    const paths = this.db
      .prepare('SELECT path FROM track_marks WHERE playedAt IS NOT NULL')
      .all()
      .map((r) => String(r.path))
    this.db.exec('UPDATE track_marks SET playedAt = NULL')
    this.emit(paths)
  }

  // ---- taking tracks out ----

  /**
   * Takes tracks out of the library and the user's own playlists. The files are not touched.
   * Hidden ones stay out when their folder is looked through again, until it is added again.
   */
  removeTracks(paths: string[], hide: boolean): void {
    const known = paths.filter((p) => this.has(p))
    if (known.length === 0) return
    const hideOne = this.db.prepare('INSERT OR IGNORE INTO hidden (path) VALUES (?)')
    const unlist = this.db.prepare(
      `DELETE FROM playlist_tracks WHERE path = ?
       AND playlist IN (SELECT id FROM playlists WHERE source = '${OWN}')`
    )
    const unfile = this.db.prepare('DELETE FROM files WHERE path = ?')
    this.together(() => {
      for (const p of known) {
        if (hide) hideOne.run(p)
        unlist.run(p)
        unfile.run(p)
      }
    })
    this.forget(known)
    this.changed({ removed: known, playlists: this.playlists(), missing: this.missingTracks() })
  }

  private hiddenPaths(): string[] {
    return this.db
      .prepare('SELECT path FROM hidden')
      .all()
      .map((r) => String(r.path))
  }

  // ---- the user's own playlists ----

  /** Adds a playlist after the others, with these tracks in it. Returns its id. */
  createPlaylist(name: string, paths: string[] = []): number {
    const position = Number(
      this.db
        .prepare(
          `SELECT COALESCE(MAX(position) + 1, 0) AS next FROM playlists WHERE source = '${OWN}'`
        )
        .get()?.next ?? 0
    )
    const id = Number(
      this.db
        .prepare(
          `INSERT INTO playlists (parent, position, name, folder, source) VALUES (NULL, ?, ?, 0, '${OWN}')`
        )
        .run(position, playlistName(name)).lastInsertRowid
    )
    this.addEntries(id, paths)
    this.changed({ playlists: this.playlists() })
    return id
  }

  /** Only the user's own playlists can be changed. */
  renamePlaylist(id: number, name: string): boolean {
    if (!this.isOwn(id)) return false
    this.db.prepare('UPDATE playlists SET name = ? WHERE id = ?').run(playlistName(name), id)
    this.changed({ playlists: this.playlists() })
    return true
  }

  deletePlaylist(id: number): boolean {
    if (!this.isOwn(id)) return false
    this.together(() => {
      this.db.prepare('DELETE FROM playlist_tracks WHERE playlist = ?').run(id)
      this.db.prepare('DELETE FROM playlists WHERE id = ?').run(id)
    })
    this.changed({ playlists: this.playlists() })
    return true
  }

  /** Adds tracks at the end, in the order given, leaving out ones already in it. Returns how many went in. */
  addToPlaylist(id: number, paths: string[]): number {
    if (!this.isOwn(id)) return 0
    const added = this.addEntries(id, paths)
    if (added > 0) this.changed({ playlists: this.playlists() })
    return added
  }

  /** Takes every entry of these tracks out of the playlist. The rest keep their order. */
  removeFromPlaylist(id: number, paths: string[]): number {
    if (!this.isOwn(id)) return 0
    const del = this.db.prepare('DELETE FROM playlist_tracks WHERE playlist = ? AND path = ?')
    let removed = 0
    this.together(() => {
      for (const p of paths) removed += Number(del.run(id, p).changes)
    })
    if (removed > 0) this.changed({ playlists: this.playlists() })
    return removed
  }

  /**
   * Puts tracks in the playlist just before `before`, or at the end for null: moved if they
   * are in it already, added if not. Each track ends up in it once.
   */
  placeInPlaylist(id: number, paths: string[], before: string | null): boolean {
    if (!this.isOwn(id) || paths.length === 0) return false
    const moving = [...new Set(paths)]
    const going = new Set(moving)
    // Dropped on itself: nothing moves.
    if (before !== null && going.has(before)) return false
    const rest = this.db
      .prepare('SELECT path FROM playlist_tracks WHERE playlist = ? ORDER BY position')
      .all(id)
      .map((r) => String(r.path))
      .filter((p) => !going.has(p))
    const at = before === null ? -1 : rest.indexOf(before)
    const order =
      at < 0 ? [...rest, ...moving] : [...rest.slice(0, at), ...moving, ...rest.slice(at)]
    const put = this.db.prepare(
      'INSERT INTO playlist_tracks (playlist, position, path) VALUES (?, ?, ?)'
    )
    this.together(() => {
      this.db.prepare('DELETE FROM playlist_tracks WHERE playlist = ?').run(id)
      order.forEach((p, i) => put.run(id, i, p))
    })
    this.changed({ playlists: this.playlists() })
    return true
  }

  /** A playlist of the user's own with the same name and tracks. Null for folders. */
  copyPlaylist(id: number): number | null {
    const from = this.playlists().find((p) => p.id === id)
    if (from === undefined || from.folder) return null
    return this.createPlaylist(from.name, from.tracks)
  }

  private isOwn(id: number): boolean {
    return (
      this.db
        .prepare(`SELECT 1 FROM playlists WHERE id = ? AND source = '${OWN}' AND folder = 0`)
        .get(id) !== undefined
    )
  }

  private addEntries(id: number, paths: string[]): number {
    const there = new Set(
      this.db
        .prepare('SELECT path FROM playlist_tracks WHERE playlist = ?')
        .all(id)
        .map((r) => String(r.path))
    )
    let position = Number(
      this.db
        .prepare(
          'SELECT COALESCE(MAX(position) + 1, 0) AS next FROM playlist_tracks WHERE playlist = ?'
        )
        .get(id)?.next ?? 0
    )
    const put = this.db.prepare(
      'INSERT INTO playlist_tracks (playlist, position, path) VALUES (?, ?, ?)'
    )
    let added = 0
    this.together(() => {
      for (const p of paths) {
        if (there.has(p)) continue
        there.add(p)
        put.run(id, position++, p)
        added++
      }
    })
    return added
  }

  /** Tells the window what these tracks look like now. */
  private emit(paths: string[]): void {
    const tracks = this.select(paths)
    if (tracks.length > 0) this.changed({ tracks })
  }

  private select(paths: string[]): LibraryTrack[] {
    const one = this.db.prepare(`${SELECT_TRACKS} WHERE t.path = ?`)
    return paths.flatMap((p) => {
      const row = one.get(p)
      return row === undefined ? [] : [toTrack(row)]
    })
  }

  close(): void {
    this.db.close()
  }

  private paths(): string[] {
    return this.db
      .prepare('SELECT path FROM tracks')
      .all()
      .map((r) => String(r.path))
  }

  private hasFolder(path: string): boolean {
    return this.db.prepare('SELECT 1 FROM folders WHERE path = ?').get(path) !== undefined
  }

  private forget(paths: string[]): void {
    if (paths.length === 0) return
    const del = this.db.prepare('DELETE FROM tracks WHERE path = ?')
    this.together(() => paths.forEach((p) => del.run(p)))
  }

  private together(work: () => void): void {
    this.db.exec('BEGIN')
    try {
      work()
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  private async scanFolder(root: string): Promise<void> {
    if (!this.hasFolder(root)) return
    const files: FoundFile[] = []
    /** Places that could not be read. What was known about them is kept. */
    const unread: string[] = []
    await this.walk(root, files, unread)
    if (!this.hasFolder(root)) return

    const lost = unread.includes(root)
    if (lost !== this.missing.has(root)) {
      if (lost) this.missing.add(root)
      else this.missing.delete(root)
      this.changed({ folders: this.folders() })
    }
    if (lost) return

    const known = new Map(
      this.db
        .prepare('SELECT path, version FROM tracks')
        .all()
        .map((r) => [String(r.path), String(r.version)])
    )
    const here = new Set(files.map((f) => f.path))
    const hidden = new Set(this.hiddenPaths())
    const gone = [...known.keys()].filter(
      (p) => isInside(p, root) && !here.has(p) && !unread.some((u) => isInside(p, u))
    )
    this.forget(gone)
    if (gone.length > 0) this.changed({ removed: gone })

    const fresh = files.filter((f) => known.get(f.path) !== f.version && !hidden.has(f.path))
    await this.store(fresh, () => this.hasFolder(root))
  }

  /** Reads the tags of new or changed files and keeps them. Stops if `still` turns false. */
  private async store(fresh: FoundFile[], still: () => boolean): Promise<void> {
    for (let i = 0; i < fresh.length; i += TAG_BATCH) {
      const batch = fresh.slice(i, i + TAG_BATCH)
      const tags = await Promise.all(
        batch.map((f) => this.readTags(f.path).catch((): Tags => ({})))
      )
      if (!still()) return
      const tracks = batch.map((f, j): LibraryTrack => {
        const name = fileName(f.path)
        return {
          path: f.path,
          title: tags[j].title?.trim() || name.slice(0, name.length - extname(name).length),
          artist: tags[j].artist?.trim() ?? '',
          album: tags[j].album?.trim() ?? '',
          genre: tags[j].genre?.trim() ?? '',
          groups: [],
          year: tags[j].year ?? null,
          format: tags[j].format ?? extname(name).slice(1).toUpperCase(),
          key: tags[j].key ?? null,
          hasArt: tags[j].art !== undefined,
          durationSec: tags[j].durationSec ?? null,
          bpm: null,
          addedAt: f.addedAt,
          version: f.version,
          status: 'new',
          preview: null,
          locked: false,
          playedAt: null,
          rating: 0,
          colour: null
        }
      })
      const put = this.db.prepare(
        `INSERT OR REPLACE INTO tracks
         (path, title, artist, album, genre, year, format, key, durationSec, bpm, addedAt, version, status, preview, art)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 'new', NULL, ?)`
      )
      this.together(() => {
        tracks.forEach((t, j) =>
          put.run(
            t.path,
            t.title,
            t.artist,
            t.album,
            t.genre,
            t.year,
            t.format,
            t.key,
            t.durationSec,
            t.addedAt,
            t.version,
            tags[j].art ?? null
          )
        )
      })
      // Marks kept about these files, such as a lock, still apply.
      this.changed({ tracks: this.select(tracks.map((t) => t.path)) })
    }
  }

  /** Files added one by one (from a rekordbox import) that are in none of the folders. */
  private looseFiles(): string[] {
    const folders = this.folders().map((f) => f.path)
    return this.db
      .prepare('SELECT path FROM files')
      .all()
      .map((r) => String(r.path))
      .filter((p) => !folders.some((f) => isInside(p, f)))
  }

  private async scanLoose(): Promise<void> {
    const known = new Map(
      this.db
        .prepare('SELECT path, version FROM tracks')
        .all()
        .map((r) => [String(r.path), String(r.version)])
    )
    const found: FoundFile[] = []
    const gone: string[] = []
    const hidden = new Set(this.hiddenPaths())
    for (const path of this.looseFiles()) {
      if (hidden.has(path)) continue
      const file = await found1(path)
      if (file === null) {
        if (known.has(path)) gone.push(path)
      } else if (known.get(path) !== file.version) found.push(file)
    }
    this.forget(gone)
    if (gone.length > 0) this.changed({ removed: gone, missing: this.missingTracks() })
    await this.store(found, () => true)
    if (found.length > 0) this.changed({ missing: this.missingTracks() })
  }

  // ---- rekordbox ----

  /**
   * Brings in a rekordbox collection: playlists, and each track's hot cues, memory cues,
   * beat grid, tempo and key. Replaces what the last import brought. Tracks whose files
   * are here but in none of the folders are added to the library one by one.
   */
  async importRekordbox(rb: RekordboxLibrary): Promise<ImportResult> {
    // The same file can be spelt differently: match without case or accent forms.
    const fold = (p: string): string => p.normalize('NFC').toLowerCase()
    const known = new Map(this.paths().map((p) => [fold(p), p]))
    const pathFor = new Map<string, string>()
    const loose: string[] = []
    let found = 0
    for (const t of rb.tracks) {
      const here = known.get(fold(t.path))
      if (here !== undefined) {
        pathFor.set(t.path, here)
        found++
      } else {
        pathFor.set(t.path, t.path)
        if (isAudioPath(t.path) && (await found1(t.path)) !== null) {
          loose.push(t.path)
          found++
        }
      }
    }
    const put = this.db.prepare(
      'INSERT OR REPLACE INTO rb_tracks (path, bpm, key, info) VALUES (?, ?, ?, ?)'
    )
    const addFile = this.db.prepare('INSERT OR IGNORE INTO files (path) VALUES (?)')
    let playlists = 0
    this.together(() => {
      this.db.exec('DELETE FROM rb_tracks')
      for (const t of rb.tracks) {
        put.run(pathFor.get(t.path) ?? t.path, t.bpm, t.key, JSON.stringify(t))
      }
      for (const path of loose) addFile.run(path)
      this.db.exec(
        "DELETE FROM playlist_tracks WHERE playlist IN (SELECT id FROM playlists WHERE source = 'rekordbox')"
      )
      this.db.exec("DELETE FROM playlists WHERE source = 'rekordbox'")
      const addList = this.db.prepare(
        "INSERT INTO playlists (parent, position, name, folder, source) VALUES (?, ?, ?, ?, 'rekordbox')"
      )
      const addEntry = this.db.prepare(
        'INSERT INTO playlist_tracks (playlist, position, path) VALUES (?, ?, ?)'
      )
      const add = (list: RekordboxPlaylist[], parent: number | null): void =>
        list.forEach((p, position) => {
          const id = Number(addList.run(parent, position, p.name, p.folder ? 1 : 0).lastInsertRowid)
          if (!p.folder) playlists++
          p.tracks.forEach((path, i) => addEntry.run(id, i, pathFor.get(path) ?? path))
          add(p.children, id)
        })
      add(rb.playlists, null)
    })
    this.changed({
      tracks: this.db.prepare(SELECT_TRACKS).all().map(toTrack),
      playlists: this.playlists(),
      missing: this.missingTracks()
    })
    if (loose.length > 0) void this.scan()
    return {
      tracks: rb.tracks.length,
      found,
      playlists,
      hotCues: rb.tracks.reduce((n, t) => n + t.hotCues.filter((c) => c !== null).length, 0),
      tempoChanges: rb.tracks.filter((t) => t.tempoChanges).length
    }
  }

  /** What rekordbox knew about this file, for the deck. Null if it was not in the import. */
  rekordboxCues(path: string): RekordboxCues | null {
    const row = this.db.prepare('SELECT info FROM rb_tracks WHERE path = ?').get(path)
    if (row === undefined) return null
    const t = JSON.parse(String(row.info)) as RekordboxTrack
    return {
      bpm: t.bpm,
      firstBeatSec: t.tempoChanges ? null : t.firstBeatSec,
      // Imports from before bars were kept have none.
      firstBarSec: t.tempoChanges ? null : (t.firstBarSec ?? null),
      hotCues: t.hotCues,
      memoryCues: t.memoryCues
    }
  }

  private playlists(): Playlist[] {
    const entries = new Map<number, string[]>()
    for (const r of this.db
      .prepare('SELECT playlist, path FROM playlist_tracks ORDER BY playlist, position')
      .all()) {
      const id = Number(r.playlist)
      const list = entries.get(id)
      if (list === undefined) entries.set(id, [String(r.path)])
      else list.push(String(r.path))
    }
    const rows = this.db
      .prepare(
        `SELECT id, parent, name, folder, source FROM playlists ORDER BY source = '${OWN}' DESC, position`
      )
      .all()
      .map((r): Playlist => ({
        id: Number(r.id),
        parent: r.parent === null ? null : Number(r.parent),
        name: String(r.name),
        folder: r.folder === 1,
        source: r.source === OWN ? 'own' : 'rekordbox',
        tracks: entries.get(Number(r.id)) ?? []
      }))
    // Parents first, each one's children in order after it.
    const out: Playlist[] = []
    const visit = (parent: number | null): void => {
      for (const p of rows.filter((r) => r.parent === parent)) {
        out.push(p)
        visit(p.id)
      }
    }
    visit(null)
    return out
  }

  /** Tracks rekordbox listed whose files are not in the library, so playlists can still show them. */
  private missingTracks(): LibraryTrack[] {
    return this.db
      .prepare(
        `SELECT rb.info FROM rb_tracks rb LEFT JOIN tracks t ON t.path = rb.path
         WHERE t.path IS NULL AND rb.path NOT IN (SELECT path FROM hidden)`
      )
      .all()
      .map((r) => {
        const t = JSON.parse(String(r.info)) as RekordboxTrack
        return {
          path: t.path,
          title: t.title || fileName(t.path),
          artist: t.artist,
          album: t.album,
          genre: t.genre,
          groups: [],
          year: t.year,
          format: t.format,
          key: t.key,
          hasArt: false,
          durationSec: t.durationSec,
          bpm: t.bpm,
          addedAt: 0,
          version: '',
          status: 'missing' as const,
          preview: null,
          locked: false,
          playedAt: null,
          rating: 0,
          colour: null
        }
      })
  }

  private async walk(dir: string, files: FoundFile[], unread: string[]): Promise<void> {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      unread.push(dir)
      return
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue // hidden files, and the ones macOS leaves on USB sticks
      const path = join(dir, e.name)
      if (e.isDirectory()) await this.walk(path, files, unread)
      else if (e.isFile() && isAudioPath(path)) {
        try {
          const s = await stat(path)
          files.push({
            path,
            version: `${s.size}-${Math.round(s.mtimeMs)}`,
            addedAt: s.birthtimeMs || s.mtimeMs
          })
        } catch {
          unread.push(path)
        }
      }
    }
  }
}
