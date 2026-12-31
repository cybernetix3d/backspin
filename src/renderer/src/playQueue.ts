import type { DeckId, EngineState } from '../../shared/types'
import { keysMatch } from '../../shared/key'
import type { LibraryTrack } from '../../shared/library'

type StorageAccess = Pick<Storage, 'getItem' | 'setItem'>
const KEY = 'up-next'

interface QueueView {
  paths: string[]
  deck: DeckId
  continuous: boolean
  open: boolean
  pending: boolean
  notice: string
}

/** A prepared track is consumed just once. Its audio buffers transfer to the engine. */
interface Player<T> {
  prepare(path: string): Promise<T | string>
  available(deck: DeckId): boolean
  start(deck: DeckId, path: string, track: T): void
}

export class PlayQueue<T> {
  view: QueueView = {
    paths: [],
    deck: 0,
    continuous: false,
    open: false,
    pending: false,
    notice: ''
  }
  private readonly listeners = new Set<() => void>()
  private ended = [false, false]
  private next: Promise<T | string> | null = null
  private serial = 0

  constructor(
    private readonly player: Player<T>,
    private readonly store: StorageAccess
  ) {
    try {
      const paths: unknown = JSON.parse(store.getItem(KEY) ?? '[]')
      if (Array.isArray(paths))
        this.view.paths = [
          ...new Set(paths.filter((p): p is string => typeof p === 'string' && p.length > 0))
        ]
    } catch {
      /* A bad save must never prevent starting the decks. */
    }
  }

  getView = (): QueueView => this.view
  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private patch(part: Partial<QueueView>): void {
    const before = this.view
    this.view = { ...before, ...part }
    if (part.paths) {
      try {
        this.store.setItem(KEY, JSON.stringify(part.paths))
      } catch {
        this.view.notice = 'Queue is only saved for this session'
      }
    }
    if (
      before.paths[0] !== this.view.paths[0] ||
      before.deck !== this.view.deck ||
      before.continuous !== this.view.continuous
    ) {
      this.next = null
      this.serial++
      this.view.pending = false
    }
    for (const cb of this.listeners) cb()
  }

  show(open: boolean): void {
    this.patch({ open })
  }
  select(deck: DeckId): void {
    if (deck !== this.view.deck) this.patch({ deck, continuous: false, notice: '' })
  }
  enable(continuous: boolean): void {
    this.patch({ continuous, notice: '' })
  }

  add(items: string[], first = false, open = true): void {
    if (!items.length) return
    const old = this.view.paths
    this.patch({
      paths: [...new Set(first ? [...items, ...old] : [...old, ...items])],
      open: open || this.view.open,
      notice: ''
    })
  }

  move(index: number, to: number): void {
    const paths = this.view.paths.slice()
    if (index < 0 || index >= paths.length || to < 0 || to >= paths.length) return
    paths.splice(to, 0, ...paths.splice(index, 1))
    this.patch({ paths })
  }

  remove(path: string): void {
    const paths = this.view.paths.filter((p) => p !== path)
    this.patch({ paths, continuous: this.view.continuous && paths.length > 0 })
  }

  clear(): void {
    this.patch({ paths: [], continuous: false, notice: '' })
  }

  /** Manual loading wins over a preparation already in flight. */
  cancel(deck: DeckId): void {
    if (deck !== this.view.deck) return
    this.serial++
    this.next = null
    this.patch({ pending: false })
  }

  update(state: EngineState): void {
    const { deck, continuous, paths, pending } = this.view
    const s = state[deck]
    const finished = s.ended && !this.ended[deck]
    this.ended[0] = !!state[0].ended
    this.ended[1] = !!state[1].ended
    if (!continuous || pending) return
    // Keep only one decoded track, and only as the deck approaches the end.
    if (s.playing && !s.looping && paths.length && s.durationSec - s.positionSec < 30 * s.rate)
      this.next ??= this.prepare(paths[0])
    if (finished) {
      if (paths.length) void this.play()
      else this.enable(false)
    }
  }

  private prepare(path: string): Promise<T | string> {
    return this.player.prepare(path).catch(() => 'Could not read the next track')
  }

  async play(): Promise<void> {
    const { deck, pending } = this.view
    if (pending || !this.view.paths.length || !this.player.available(deck)) return
    this.patch({ pending: true, notice: '' })
    while (this.view.paths.length) {
      const path = this.view.paths[0]
      const serial = this.serial
      const track = await (this.next ?? this.prepare(path))
      if (serial !== this.serial) return
      if (!this.player.available(deck)) {
        this.patch({ pending: false })
        return
      }
      if (typeof track !== 'string') {
        this.player.start(deck, path, track)
        this.remove(path)
        return
      }
      this.skip(path, track)
      this.patch({ pending: this.view.paths.length > 0 })
    }
  }

  /** Leaves out a track that cannot be played, and says why. */
  skip(path: string, why: string): void {
    this.remove(path)
    this.patch({ notice: 'Skipped ' + (path.split(/[\\/]/).pop() ?? path) + ' · ' + why })
  }
}

type Match = { track: LibraryTrack; keyMatch: boolean; delta: number; scale: number }

/** Match the last queued track, or the playing deck. Respect the current search and filters. */
export function suggestions(
  rows: LibraryTrack[],
  ref: Pick<LibraryTrack, 'bpm' | 'key'>,
  exclude: Set<string>,
  playedSince: number
): Match[] {
  const bpm = ref.bpm
  if (!bpm) return []
  const matches: Match[] = []
  for (const track of rows) {
    if (
      track.status !== 'ready' ||
      !track.bpm ||
      exclude.has(track.path) ||
      (track.playedAt !== null && track.playedAt >= playedSince)
    )
      continue
    const scale = track.bpm < bpm * 0.75 ? 2 : track.bpm > bpm * 1.5 ? 0.5 : 1
    const delta = track.bpm * scale - bpm
    if (Math.abs(delta) > bpm * 0.1 + 1e-6) continue
    const keyMatch = ref.key !== null && track.key !== null && keysMatch(ref.key, track.key)
    matches.push({ track, keyMatch, delta, scale })
  }
  return matches
    .sort(
      (a, b) =>
        Number(b.keyMatch) - Number(a.keyMatch) ||
        Math.abs(a.delta) - Math.abs(b.delta) ||
        b.track.rating - a.track.rating
    )
    .slice(0, 3)
}
