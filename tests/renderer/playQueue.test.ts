import { expect, test, vi } from 'vitest'
import { PlayQueue, suggestions } from '../../src/renderer/src/playQueue'
import { EngineCore } from '../../src/audio/core/engine-core'
import type { LibraryTrack } from '../../src/shared/library'

function fixture(): {
  engine: EngineCore
  q: PlayQueue<{ path: string }>
  start: ReturnType<typeof vi.fn>
  prepare: ReturnType<typeof vi.fn>
  store: Pick<Storage, 'getItem' | 'setItem'>
  end: (deck: 0 | 1) => void
} {
  const engine = new EngineCore(48000)
  const start = vi.fn()
  const prepare = vi.fn(async (path: string) => (path === 'bad' ? 'Unreadable' : { path }))
  let saved: string | null = null
  const store = {
    getItem: () => saved,
    setItem: (_key: string, value: string) => {
      saved = value
    }
  }
  const q = new PlayQueue<{ path: string }>(
    { start, prepare, available: (d) => !engine.state()[d].playing },
    store
  )
  const end = (deck: 0 | 1): void => {
    const d = engine.decks[deck]
    d.load([new Float32Array(128)], 48000, true)
    q.update(engine.state())
    d.process(new Float32Array(128), new Float32Array(128))
    q.update(engine.state())
  }
  return { q, start, prepare, store, end, engine }
}

test('only the chosen deck advances once on each natural end, preloading once and stopping after the queue', async () => {
  const { q, start, prepare, end, engine } = fixture()
  q.add(['one', 'two'])
  end(0)
  expect(start).not.toHaveBeenCalled()
  q.select(1)
  q.enable(true)
  end(0)
  expect(prepare).not.toHaveBeenCalled()
  end(1)
  q.update(engine.state())
  await vi.waitFor(() => expect(start).toHaveBeenCalledWith(1, 'one', { path: 'one' }))
  expect(q.view.paths).toEqual(['two'])
  expect(prepare).toHaveBeenCalledTimes(1)
  end(1)
  await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(2))
  expect(q.view.continuous).toBe(false)
  end(1)
  expect(start).toHaveBeenCalledTimes(2)
})

test('play next moves selections to the front in order and saves changes without arming playback', () => {
  const { q, store } = fixture()
  q.add(['a', 'b', 'c'])
  q.add(['c', 'b'], true)
  q.move(1, 2)
  expect(q.view.paths).toEqual(['c', 'a', 'b'])
  q.remove('a')
  q.enable(true)
  const restored = new PlayQueue({ start: vi.fn(), prepare: vi.fn(), available: () => true }, store)
  expect(restored.view.paths).toEqual(['c', 'b'])
  expect(restored.view.continuous).toBe(false)
})

test('unreadable files are skipped without retrying forever', async () => {
  const { q, start } = fixture()
  q.add(['bad', 'good'])
  await q.play()
  expect(start).toHaveBeenCalledWith(0, 'good', { path: 'good' })
  expect(q.view.notice).toContain('bad')
  expect(q.view.paths).toEqual([])
})

test('turning off, manual loading, changing the deck or replacing the first entry cancels a pending advance', async () => {
  for (const reason of ['off', 'load', 'deck', 'head']) {
    const { q, start } = fixture()
    q.add(['x', 'y'])
    q.enable(true)
    const advancing = q.play()
    if (reason === 'off') q.enable(false)
    if (reason === 'load') q.cancel(0)
    if (reason === 'deck') q.select(1)
    if (reason === 'head') q.move(1, 0)
    await advancing
    expect(start).not.toHaveBeenCalled()
    expect(q.view.pending).toBe(false)
    expect(q.view.paths).toHaveLength(2)
  }
})

test('suggestions prefer key matches, handle half time, and exclude played or queued tracks', () => {
  const track = (
    path: string,
    bpm: number,
    key: number,
    playedAt: number | null = null
  ): LibraryTrack => ({ path, bpm, key, status: 'ready', playedAt }) as LibraryTrack
  const rows = [
    track('other', 124, 0),
    track('half', 63, 13),
    track('queued', 125, 13),
    track('played', 125, 13, 110),
    track('far', 160, 13)
  ]
  const next = suggestions(rows, { bpm: 124, key: 13 }, new Set(['queued']), 100)
  expect(next.map((x) => x.track.path)).toEqual(['half', 'other'])
  expect(next[0]).toMatchObject({ scale: 2, delta: 2, keyMatch: true })
})
