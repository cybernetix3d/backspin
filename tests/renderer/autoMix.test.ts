// Auto mix run through the real sound engine, Beat Sync, mixer and queue, on click tracks.
// The clicks that come out are timed, so "beat matched" is what a listener would hear.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { BLOCK_FRAMES, EngineCore } from '../../src/audio/core/engine-core'
import { barStart, type BeatGrid } from '../../src/audio/beatgrid'
import type { MixTrack } from '../../src/audio/mixPlan'
import { MixerState } from '../../src/controller/mixer'
import { Performance } from '../../src/controller/performance'
import { AutoMix, HANDS_OFF_MS } from '../../src/renderer/src/autoMix'
import { PlayQueue } from '../../src/renderer/src/playQueue'
import type { DeckId, EngineCommand } from '../../src/shared/types'

const SR = 8000
const CLICK = 24
const none = Array<null>(8).fill(null)

interface Song {
  bpm: number | null
  /** Where bars and phrases start. */
  bar: number
  seconds: number
  blendBars: number
}
type Loaded = MixTrack & { path: string; song: Song }

const songs: Record<string, Song> = {
  one: { bpm: 124, bar: 0.4, seconds: 60, blendBars: 8 },
  two: { bpm: 128, bar: 1.1, seconds: 60, blendBars: 8 },
  three: { bpm: 120, bar: 0.25, seconds: 60, blendBars: 8 },
  four: { bpm: 63, bar: 0.7, seconds: 60, blendBars: 4 },
  five: { bpm: 126, bar: 0.1, seconds: 60, blendBars: 8 },
  loose: { bpm: null, bar: 0, seconds: 40, blendBars: 0 },
  fast: { bpm: 160, bar: 0.2, seconds: 40, blendBars: 8 },
  tiny: { bpm: 125, bar: 0, seconds: 5, blendBars: 1 }
}

/** A click on each beat, twice as loud on each phrase's first. */
function clicks(song: Song): Float32Array {
  const out = new Float32Array(song.seconds * SR)
  const beat = 60 / (song.bpm ?? 100)
  for (let n = Math.ceil(-song.bar / beat); song.bar + n * beat < song.seconds - 0.05; n++) {
    const at = Math.round((song.bar + n * beat) * SR)
    out.fill(n % 16 === 0 ? 0.8 : 0.4, at, at + CLICK)
  }
  return out
}

function loadable(path: string): Loaded {
  const song = songs[path]
  const { bpm, bar, seconds } = song
  const beat = 60 / (bpm ?? 100)
  const grid: BeatGrid | null =
    bpm === null ? null : { bpm, firstBeatSec: bar % beat, firstBarSec: bar }
  const blend = bpm === null ? seconds / 4 : song.blendBars * 4 * beat
  const end =
    bpm === null ? seconds - 0.5 : bar + Math.floor((seconds - 0.5 - bar) / (4 * beat)) * 4 * beat
  return {
    path,
    song,
    grid,
    durationSec: seconds,
    points: { in: bar, fullyIn: bar + blend, out: end - blend, fullyOut: end }
  }
}

let now: number
let frame: number
let core: EngineCore
let perf: Performance
let mixer: MixerState
let queue: PlayQueue<Loaded>
let auto: AutoMix<Loaded>
let tracks: [Loaded | null, Loaded | null]
let sent: EngineCommand[]
/** Every time a deck started playing: which deck, which track, and when. */
let starts: { deck: DeckId; path: string; at: number }[]
let playing: boolean[]
let refuse: Set<string>
/** Each report while both decks play: how far apart their beats and phrases are, in ms and beats. */
let blends: { at: number; from: DeckId; ms: number; phrase: number; x: number }[]
/** Reports the page has not got to yet. */
let busyUntil: number

const deckName = (): string => starts.map((s) => 'AB'[s.deck]).join('')

function report(): void {
  const s = core.state()
  for (const d of [0, 1] as DeckId[]) {
    if (s[d].playing && !playing[d]) starts.push({ deck: d, path: tracks[d]!.path, at: now })
    playing[d] = s[d].playing
  }
  perf.onState(s)
  auto.update(s)
  queue.update(s)
  const [a, b] = tracks
  if (s[0].playing && s[1].playing && a?.grid && b?.grid) {
    const beats = [a, b].map((t, i) => ((s[i].positionSec - barStart(t.grid!)) * t.grid!.bpm) / 60)
    const half = perf.bpm(0)! / a.grid.bpm > 0 ? Math.round((a.grid.bpm / b.grid.bpm) * 2) / 2 : 1
    const ratio = half >= 1.5 ? 2 : half <= 0.5 ? 0.5 : 1
    const apart = beats[0] - beats[1] * ratio
    const near = (n: number, m: number): number => n - Math.round(n / m) * m
    blends.push({
      at: now,
      from: auto.view.deck,
      ms: (near(apart, 1) * 60000) / perf.bpm(0)!,
      phrase: Math.round(near(apart, 16 * Math.min(1, ratio))),
      x: mixer.positions.crossfader
    })
  }
}

/** Plays on. The page gets a report about 60 times a second, and promises settle in between. */
async function run(seconds: number, each: () => boolean | void = () => {}): Promise<void> {
  const out = Array.from({ length: 4 }, () => new Float32Array(BLOCK_FRAMES))
  const until = frame + seconds * SR
  while (frame < until) {
    core.render(out)
    frame += BLOCK_FRAMES
    now = (frame / SR) * 1000
    if (now < busyUntil) continue
    report()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    if (each() === true) return
  }
}
const until = (test: () => boolean, most = 200): Promise<void> =>
  run(most, test).then(() => expect(test(), 'did not happen in ' + most + ' s').toBe(true))

const load = (deck: DeckId, track: Loaded): void => {
  tracks[deck] = track
  core.apply({
    type: 'load',
    deck,
    channels: [clicks(track.song), clicks(track.song)],
    sampleRate: SR
  })
  perf.trackLoaded(deck, track.grid, none)
}

beforeEach(() => {
  now = frame = busyUntil = 0
  sent = []
  starts = []
  blends = []
  playing = [false, false]
  tracks = [null, null]
  refuse = new Set()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  core = new EngineCore(SR)
  const send = (cmd: EngineCommand): void => {
    sent.push(cmd)
    core.apply(cmd)
  }
  mixer = new MixerState(null)
  perf = new Performance(send, mixer)
  mixer.onChange = (positions) => {
    core.apply({ type: 'mixer', positions })
    perf.mixerChanged()
  }
  const free = (d: DeckId): boolean => !core.state()[d].playing && !core.state()[d].scratching
  queue = new PlayQueue<Loaded>(
    {
      prepare: async (path) => loadable(path),
      available: free,
      start: (deck, _path, track) => {
        load(deck, track)
        core.apply({ type: 'play', deck })
      }
    },
    { getItem: () => null, setItem: () => {} }
  )
  auto = new AutoMix<Loaded>(
    {
      prepare: async (path) => (refuse.has(path) ? 'Could not read this file' : loadable(path)),
      available: free,
      install: (deck, _path, track) => load(deck, track),
      track: (deck) => tracks[deck]
    },
    queue,
    perf,
    mixer,
    send
  )
})
afterEach(() => void vi.restoreAllMocks())

/** The reports from blends, once Beat Sync has had a moment to line each one up. */
const settled = (): typeof blends => blends.filter((_, i) => isSettled(i))
function isSettled(i: number): boolean {
  let first = i
  while (first > 0 && blends[first].at - blends[first - 1].at < 500) first--
  return blends[i].at - blends[first].at > 700
}

describe('auto mix', () => {
  test('plays five tracks A, B, A, B, A with beats and phrases together, then stops', async () => {
    queue.add(['one', 'two', 'three', 'four', 'five'])
    auto.turn(true)
    const x: number[] = []
    await until(() => {
      x.push(mixer.positions.crossfader)
      return !auto.view.on
    }, 400)
    expect(deckName()).toBe('ABABA')
    expect(starts.map((s) => s.path)).toEqual(['one', 'two', 'three', 'four', 'five'])
    const inTime = settled()
    expect(inTime.length).toBeGreaterThan(1000)
    expect(Math.max(...inTime.map((b) => Math.abs(b.ms)))).toBeLessThan(5)
    expect(new Set(inTime.map((b) => Math.abs(b.phrase)))).toEqual(new Set([0]))
    // The crossfader went right across and back, twice, and never jumped.
    expect(Math.min(...x)).toBe(0)
    expect(Math.max(...x)).toBe(1)
    expect(Math.max(...x.slice(2).map((v, i) => Math.abs(v - x[i + 1])))).toBeLessThan(0.05)
    // The music never stopped until the end.
    expect(core.state().some((d) => d.playing)).toBe(false)
    expect(queue.view.paths).toEqual([])
    expect(auto.view.phase).toBe('off')
  })

  test('there is no gap: one deck is always playing at full level', async () => {
    queue.add(['one', 'two', 'three'])
    auto.turn(true)
    await until(() => core.state()[0].playing)
    await until(() => {
      const s = core.state()
      if (auto.view.on) {
        expect(s[0].playing || s[1].playing).toBe(true)
        const { crossfader } = mixer.positions
        const full = (d: DeckId): boolean =>
          s[d].playing && (d === 0 ? crossfader <= 0.5 : crossfader >= 0.5)
        expect(full(0) || full(1)).toBe(true)
      }
      return starts.length === 3
    }, 300)
  })

  test('each track goes back to its own tempo after its blend', async () => {
    queue.add(['one', 'two'])
    auto.turn(true)
    await until(() => auto.view.phase === 'mixing')
    expect(perf.bpm(1)).toBeCloseTo(124, 6)
    await until(() => auto.view.phase === 'playing')
    expect(perf.master).toBe(1)
    await run(6)
    expect(perf.bpm(1)!).toBeGreaterThan(125)
    expect(perf.bpm(1)!).toBeLessThan(127.5)
    await run(12)
    expect(perf.bpm(1)).toBeCloseTo(128, 6)
  })

  test('joins a track that is already playing, and leaves the next one ready', async () => {
    load(1, loadable('one'))
    core.apply({ type: 'play', deck: 1 })
    await run(1)
    queue.add(['two'])
    auto.turn(true)
    await run(1)
    expect(auto.view).toMatchObject({ phase: 'playing', deck: 1, ready: true, matched: true })
    expect(tracks[0]?.path).toBe('two')
    expect(core.state()[0].playing).toBe(false)
    // It stays first in the list until it plays, so it can still be changed.
    expect(queue.view.paths).toEqual(['two'])
    queue.add(['three'], true)
    await run(1)
    expect(tracks[0]?.path).toBe('three')
    const left = auto.countdown()!
    const at = now
    await until(() => auto.view.phase === 'mixing')
    expect((now - at) / 1000).toBeCloseTo(left, 1)
    await run(0.1)
    expect(starts.map((s) => s.path)).toEqual(['one', 'three'])
  })

  test('a page that was busy as the blend began still lands on the right beat of the phrase', async () => {
    queue.add(['one', 'two'])
    auto.turn(true)
    await until(() => (auto.countdown() ?? 9) < 0.03)
    // The reports from the next half second arrive late, by more than half a beat.
    const real = core.apply.bind(core)
    const held: EngineCommand[] = []
    core.apply = (cmd) => {
      held.push(cmd)
      return true
    }
    await until(() => auto.view.phase === 'mixing', 1)
    await run(0.4)
    core.apply = real
    held.forEach(real)
    await run(2)
    expect(blends.at(-1)!.phrase).toBe(0)
    expect(Math.abs(blends.at(-1)!.ms)).toBeLessThan(5)
  })
})

describe('tracks that cannot be blended as planned', () => {
  test.each(['loose', 'fast'])('%s fades in at the end, at its own tempo', async (path) => {
    queue.add(['one', path, 'two'])
    auto.turn(true)
    await until(() => auto.view.phase === 'mixing')
    expect(auto.view.matched).toBe(false)
    expect(core.state()[0].positionSec).toBeGreaterThan(50)
    expect(core.state()[1].rate).toBe(1)
    await until(() => auto.view.phase === 'playing')
    await until(() => auto.view.phase === 'mixing')
    await until(() => !auto.view.on)
    expect(deckName()).toBe('ABA')
  })

  test('very short tracks still take their turn', async () => {
    songs.tiny2 = { ...songs.tiny, bar: 0.1 }
    queue.add(['one', 'tiny', 'tiny2', 'two'])
    auto.turn(true)
    await until(() => !auto.view.on)
    expect(deckName()).toBe('ABAB')
  })

  test('a file that will not load is skipped, and the decks still take turns', async () => {
    refuse.add('two')
    queue.add(['one', 'two', 'three', 'four'])
    auto.turn(true)
    await run(1)
    expect(queue.view.notice).toContain('Skipped two')
    await until(() => !auto.view.on, 300)
    expect(starts.map((s) => s.path)).toEqual(['one', 'three', 'four'])
    expect(deckName()).toBe('ABA')
  })

  test('jumping near the end makes a shorter blend', async () => {
    queue.add(['one', 'two'])
    auto.turn(true)
    await run(2)
    core.apply({ type: 'seek', deck: 0, seconds: 50 })
    await until(() => auto.view.phase === 'mixing')
    expect(auto.countdown()!).toBeLessThan(9)
    await until(() => auto.view.phase === 'playing')
    expect(settled().every((b) => Math.abs(b.ms) < 5)).toBe(true)
    expect(deckName()).toBe('AB')
  })

  test('a list that runs out can be added to while the last track plays', async () => {
    queue.add(['one'])
    auto.turn(true)
    await run(10)
    expect(auto.view).toMatchObject({ on: true, phase: 'playing', ready: false })
    queue.add(['two'])
    await until(() => auto.view.phase === 'mixing')
  })
})

describe('hands on', () => {
  const toBlend = async (): Promise<void> => {
    queue.add(['one', 'two', 'three'])
    auto.turn(true)
    await until(() => auto.view.phase === 'mixing')
    await run(4)
  }

  test('moving the crossfader hands over the mix, and auto mix carries on afterwards', async () => {
    await toBlend()
    mixer.handle({ type: 'sharedKnob', knob: 'crossfader', value: 0.9 })
    // No controller was seen before this: the channel faders must not drop.
    expect(mixer.positions.channels.map((c) => c.fader)).toEqual([1, 1])
    await run(0.5)
    expect(auto.view.phase).toBe('yours')
    expect(mixer.positions).toMatchObject({ crossfader: 0.9, smartFader: false })
    await run(3)
    expect(mixer.positions.crossfader).toBe(0.9)
    core.apply({ type: 'pause', deck: 0 })
    await run(HANDS_OFF_MS / 1000 - 1)
    expect(auto.view.phase).toBe('yours')
    await run(2)
    expect(auto.view).toMatchObject({ phase: 'playing', deck: 1, ready: true })
    await until(() => starts.length === 3)
    expect(starts.map((s) => s.path)).toEqual(['one', 'two', 'three'])
    expect(mixer.positions.crossfader).toBeGreaterThan(0.95)
  })

  test('a worn crossfader that jitters does not take over', async () => {
    mixer.handle({ type: 'sharedKnob', knob: 'crossfader', value: 0.5 })
    for (const deck of [0, 1] as DeckId[])
      mixer.handle({ type: 'knob', deck, knob: 'fader', value: 1 })
    await toBlend()
    mixer.handle({ type: 'sharedKnob', knob: 'crossfader', value: 0.51 })
    await run(1)
    expect(auto.view.phase).toBe('mixing')
  })

  test('stopping the new deck goes back to the old one and skips that track', async () => {
    await toBlend()
    await run(6)
    core.apply({ type: 'pause', deck: 1 })
    await run(1.5)
    expect(auto.view).toMatchObject({ phase: 'yours', deck: 0 })
    expect(mixer.positions.crossfader).toBe(0)
    core.apply({ type: 'seek', deck: 0, seconds: 20 })
    await run(HANDS_OFF_MS / 1000)
    expect(tracks[1]?.path).toBe('three')
    await until(() => auto.view.phase === 'mixing')
  })

  test('stopping the old deck finishes the blend at once', async () => {
    await toBlend()
    core.apply({ type: 'pause', deck: 0 })
    await run(1.2)
    expect(auto.view).toMatchObject({ phase: 'playing', deck: 1 })
    expect(mixer.positions.crossfader).toBe(1)
  })

  test('scratching and knobs do not stop the blend, and the beats come back together', async () => {
    await toBlend()
    core.apply({ type: 'scratchStart', deck: 1 })
    core.apply({ type: 'scratchMove', deck: 1, seconds: -0.13 })
    await run(0.4)
    core.apply({ type: 'scratchEnd', deck: 1 })
    mixer.press({ type: 'knob', deck: 0, knob: 'high', value: 0.2 })
    await run(1)
    expect(auto.view.phase).toBe('mixing')
    expect(Math.abs(blends.at(-1)!.ms)).toBeLessThan(5)
  })

  test('starting the other deck by hand is left alone', async () => {
    queue.add(['one', 'two', 'three'])
    auto.turn(true)
    await run(5)
    core.apply({ type: 'play', deck: 1 })
    await run(1)
    expect(auto.view.phase).toBe('yours')
    expect(queue.view.paths).toEqual(['three'])
  })

  test('pausing the only deck waits, and Play carries on', async () => {
    queue.add(['one', 'two'])
    auto.turn(true)
    await run(5)
    core.apply({ type: 'pause', deck: 0 })
    await run(20)
    expect(auto.view.phase).toBe('paused')
    expect(starts).toHaveLength(1)
    core.apply({ type: 'play', deck: 0 })
    await until(() => auto.view.phase === 'mixing')
  })

  test('a loop holds the mix off until it is left', async () => {
    queue.add(['one', 'two'])
    auto.turn(true)
    await run(5)
    const { points, grid } = loadable('one')
    core.apply({ type: 'seek', deck: 0, seconds: points.out - 1 })
    core.apply({
      type: 'loop',
      deck: 0,
      startSec: points.out - 1,
      endSec: points.out - 1 + 240 / grid!.bpm
    })
    await run(15)
    expect(auto.view.phase).toBe('playing')
    core.apply({ type: 'loopOff', deck: 0 })
    await until(() => auto.view.phase === 'mixing', 12)
  })

  test('turned off during a blend, it finishes that one and does no more', async () => {
    await toBlend()
    auto.turn(false)
    expect(auto.view).toMatchObject({ on: false, phase: 'mixing' })
    await until(() => auto.view.phase === 'off')
    expect(core.state().map((d) => d.playing)).toEqual([false, true])
    await run(60)
    expect(starts).toHaveLength(2)
    expect(queue.view.paths).toEqual(['three'])
  })

  test('a channel fader that is down is opened for the deck coming in', async () => {
    mixer.handle({ type: 'knob', deck: 0, knob: 'fader', value: 0.9 })
    mixer.handle({ type: 'knob', deck: 1, knob: 'fader', value: 0 })
    await toBlend()
    expect(mixer.positions.channels.map((c) => c.fader)).toEqual([0.9, 1])
    expect(mixer.isSure('fader1')).toBe(false)
  })

  test('a track loaded by hand goes first', async () => {
    queue.add(['one', 'two'])
    auto.turn(true)
    await run(3)
    load(1, loadable('five'))
    auto.loaded('five')
    await run(1)
    expect(tracks[1]?.path).toBe('five')
    expect(queue.view.paths).toEqual(['five', 'two'])
  })
})

describe('with continuous play', () => {
  test('only one of them is on', () => {
    queue.add(['one', 'two'])
    queue.enable(true)
    auto.turn(true)
    expect(queue.view.continuous).toBe(false)
    queue.enable(true)
    expect(auto.view.on).toBe(false)
  })

  test('nothing to play: it stays off', () => {
    auto.turn(true)
    expect(auto.view.on).toBe(false)
  })
})
