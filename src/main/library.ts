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
  type LibraryChange,
  type LibraryContents,
  type LibraryFolder,
  type LibraryTrack,
  type TrackStatus
} from '../shared/library'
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
/** Everything but the cover itself, which is fetched when it is needed. */
const COLUMNS =
  'path, title, artist, album, genre, year, format, key, durationSec, bpm, addedAt, version, status, preview, art IS NOT NULL AS hasArt'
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
  }

  contents(): LibraryContents {
    return {
      folders: this.folders(),
      tracks: this.db.prepare(`SELECT ${COLUMNS} FROM tracks`).all().map(toTrack)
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
    const gone = this.paths().filter(
      (p) => isInside(p, path) && !kept.some((f) => isInside(p, f.path))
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
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM tracks WHERE path = ?`).get(path)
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
    for (let i = 0; i < fresh.length; i += TAG_BATCH) {
      const batch = fresh.slice(i, i + TAG_BATCH)
      const tags = await Promise.all(
        batch.map((f) => this.readTags(f.path).catch((): Tags => ({})))
      )
      if (!this.hasFolder(root)) return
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
