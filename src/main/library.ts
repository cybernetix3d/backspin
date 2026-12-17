// The music library: which folders have been added, what is in them, and what
// analysis found. Kept in one SQLite file, so each track is only analysed once.
// Music files are only ever read.
import { readdir, stat } from 'fs/promises'
import { extname, join, resolve } from 'path'
import { DatabaseSync } from 'node:sqlite'
import {
  fileName,
  isInside,
  type Analysis,
  type ImportResult,
  type LibraryChange,
  type LibraryContents,
  type LibraryFolder,
  type LibraryTrack,
  type Playlist,
  type RekordboxCues,
  type TrackStatus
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
const SELECT_TRACKS = `SELECT t.path, title, artist, album, genre, year, format,
  COALESCE(rb.key, t.key) AS key, durationSec, COALESCE(rb.bpm, t.bpm) AS bpm,
  addedAt, version, status, preview, art IS NOT NULL AS hasArt
  FROM tracks t LEFT JOIN rb_tracks rb ON rb.path = t.path`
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
    year: row.year as number | null,
    format: String(row.format),
    key: row.key as number | null,
    hasArt: row.hasArt === 1,
    durationSec: row.durationSec as number | null,
    bpm: row.bpm as number | null,
    addedAt: Number(row.addedAt),
    version: String(row.version),
    status: row.status as TrackStatus,
    preview: row.preview as Uint8Array | null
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
    const row = this.db.prepare(`${SELECT_TRACKS} WHERE t.path = ?`).get(path)
    if (row !== undefined) this.changed({ tracks: [toTrack(row)] })
    return true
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
    const gone = [...known.keys()].filter(
      (p) => isInside(p, root) && !here.has(p) && !unread.some((u) => isInside(p, u))
    )
    this.forget(gone)
    if (gone.length > 0) this.changed({ removed: gone })

    const fresh = files.filter((f) => known.get(f.path) !== f.version)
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
          year: tags[j].year ?? null,
          format: tags[j].format ?? extname(name).slice(1).toUpperCase(),
          key: tags[j].key ?? null,
          hasArt: tags[j].art !== undefined,
          durationSec: tags[j].durationSec ?? null,
          bpm: null,
          addedAt: f.addedAt,
          version: f.version,
          status: 'new',
          preview: null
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
      this.changed({ tracks })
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
    for (const path of this.looseFiles()) {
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
      .prepare('SELECT id, parent, name, folder, source FROM playlists ORDER BY position')
      .all()
      .map((r): Playlist => ({
        id: Number(r.id),
        parent: r.parent === null ? null : Number(r.parent),
        name: String(r.name),
        folder: r.folder === 1,
        source: r.source === 'own' ? 'own' : 'rekordbox',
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
        'SELECT rb.info FROM rb_tracks rb LEFT JOIN tracks t ON t.path = rb.path WHERE t.path IS NULL'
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
          year: t.year,
          format: t.format,
          key: t.key,
          hasArt: false,
          durationSec: t.durationSec,
          bpm: t.bpm,
          addedAt: 0,
          version: '',
          status: 'missing' as const,
          preview: null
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
