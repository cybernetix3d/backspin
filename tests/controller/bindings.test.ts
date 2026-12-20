import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Bindings } from '../../src/controller/bindings'
import { Performance } from '../../src/controller/performance'
import { MixerState } from '../../src/controller/mixer'
import { Flx4Decoder, JOG_TICKS_PER_REV } from '../../src/controller/flx4'
import { BUILD_PADS } from '../../src/shared/build'
import type { DeckState, EngineCommand, EngineState } from '../../src/shared/types'

function deck(over: Partial<DeckState> = {}): DeckState {
  return { loaded: true, playing: false, positionSec: 10, durationSec: 300, cueSec: 0, rate: 1, scratching: false, looping: false, loopStartSec: 0, loopEndSec: 0, level: 0, keyLock: false, keyShift: 0, ...over }
}
function st(a: Partial<DeckState> = {}, b: Partial<DeckState> = {}): EngineState {
  return [deck(a), deck(b)]
}

let sent: EngineCommand[]
let leds: number[][]
let b: Bindings
let perf: Performance

beforeEach(() => {
  vi.useFakeTimers()
  sent = []
  leds = []
  const send = (c: EngineCommand): void => void sent.push(c)
  const mixer = new MixerState(null)
  perf = new Performance(send, mixer)
  b = new Bindings(send, (bytes) => leds.push(bytes), mixer, perf)
  b.onState(st())
  leds.length = 0
})
afterEach(() => vi.useRealTimers())

describe('Bindings', () => {
  test('play toggles using engine state', () => {
    b.handle({ type: 'play', deck: 0, down: true })
    b.handle({ type: 'play', deck: 0, down: false })
    expect(sent).toEqual([{ type: 'play', deck: 0 }])
    b.onState(st({ playing: true }))
    b.handle({ type: 'play', deck: 0, down: true })
    expect(sent[1]).toEqual({ type: 'pause', deck: 0 })
  })

  test('the browse knob turns and presses', () => {
    const seen: (number | 'press')[] = []
    b.onBrowse = (n) => seen.push(n)
    b.onBrowsePress = () => seen.push('press')
    b.handle({ type: 'browseTurn', ticks: -2 })
    b.handle({ type: 'browsePress', down: true })
    b.handle({ type: 'browsePress', down: false })
    expect(seen).toEqual([-2, 'press'])
    expect(sent).toEqual([])
  })

  test('cue press and release', () => {
    b.handle({ type: 'cue', deck: 1, down: true })
    b.handle({ type: 'cue', deck: 1, down: false })
    expect(sent).toEqual([{ type: 'cueDown', deck: 1 }, { type: 'cueUp', deck: 1 }])
  })

  test('no tempo is sent until the fader is first moved', () => {
    b.handle({ type: 'play', deck: 0, down: true })
    expect(sent.some((c) => c.type === 'setRate')).toBe(false)
    b.handle({ type: 'tempo', deck: 0, fader01: 1 })
    const rates = sent.filter((c) => c.type === 'setRate')
    expect(rates).toHaveLength(1)
    expect((rates[0] as { rate: number }).rate).toBeCloseTo(1.1, 9)
  })

  test('touch, turn, release scratches', () => {
    b.handle({ type: 'jogTouch', deck: 0, down: true })
    b.handle({ type: 'jogTurn', deck: 0, surface: 'top', ticks: 36 })
    b.handle({ type: 'jogTouch', deck: 0, down: false })
    expect(sent[0]).toEqual({ type: 'scratchStart', deck: 0 })
    expect(sent[1].type).toBe('scratchMove')
    expect((sent[1] as { seconds: number }).seconds).toBeCloseTo((36 / JOG_TICKS_PER_REV) * 1.8, 9)
    expect(sent[2]).toEqual({ type: 'scratchEnd', deck: 0 })
  })

  // The FLX4 edge sends one tick per message, a few ms apart, so the nudge must
  // follow how fast the edge turns, not the size of each message.
  const bends = (): number[] => sent.flatMap((c) => (c.type === 'nudge' ? [c.bend] : []))
  const turnEdge = (ticksPerSec: number, ms: number, dir = 1): void => {
    const gap = 1000 / ticksPerSec
    for (let t = 0; t < ms; t += gap) {
      b.handle({ type: 'jogTurn', deck: 0, surface: 'side', ticks: dir })
      vi.advanceTimersByTime(gap)
    }
  }

  test('a gentle edge push bends a playing deck by a few percent', () => {
    b.onState(st({ playing: true }))
    turnEdge(150, 200)
    const last = bends().at(-1)!
    expect(last).toBeGreaterThan(0.05)
    expect(last).toBeLessThan(0.1)
  })

  test('a harder push bends more, up to 20%, and backwards slows down', () => {
    b.onState(st({ playing: true }))
    turnEdge(600, 200, -1)
    expect(bends().at(-1)).toBe(-0.2)
  })

  test('the bend lets go 100 ms after the edge stops', () => {
    b.onState(st({ playing: true }))
    turnEdge(150, 200)
    const count = sent.length
    vi.advanceTimersByTime(90)
    expect(sent).toHaveLength(count)
    vi.advanceTimersByTime(20)
    expect(sent.at(-1)).toEqual({ type: 'nudge', deck: 0, bend: 0 })
  })

  test('side turns fine-position a paused deck, adding up between state updates', () => {
    const step = (72 / JOG_TICKS_PER_REV) * 1.8
    b.handle({ type: 'jogTurn', deck: 1, surface: 'side', ticks: 72 })
    b.handle({ type: 'jogTurn', deck: 1, surface: 'side', ticks: 72 })
    expect(sent[0]).toEqual({ type: 'seek', deck: 1, seconds: 10 + step })
    expect((sent[1] as { seconds: number }).seconds).toBeCloseTo(10 + 2 * step, 9)
  })

  test('a deck with nothing loaded ignores the jog', () => {
    b.onState(st({ loaded: false }))
    b.handle({ type: 'jogTurn', deck: 0, surface: 'side', ticks: 5 })
    expect(sent).toEqual([])
  })

  test('load button asks for a track', () => {
    const asked: number[] = []
    b.onLoadRequest = (d) => asked.push(d)
    b.handle({ type: 'load', deck: 1 })
    expect(asked).toEqual([1])
  })

  test('FLX4 PAD FX 2 arms the programmed build and BUILD holds the extra effects', () => {
    vi.setSystemTime(0)
    const decoder = new Flx4Decoder()
    const midi = (...bytes: number[]): void => {
      const event = decoder.decode(new Uint8Array(bytes))
      if (event === null) throw new Error('Unexpected MIDI message')
      b.handle(event)
    }
    perf.builds.setTrack(0, { bpm: 120, firstBeatSec: 0 }, [64], { marks: [], rejected: [] })
    const recipe = { ...BUILD_PADS[2], bars: 4, name: 'Drum fill' }
    perf.builds.setRecipe(1, recipe)
    midi(0x90, 0x6b, 0x7f)
    midi(0x97, 0x51, 0x7f)
    midi(0x97, 0x51, 0x00)
    expect(sent.at(-1)).toMatchObject({ type: 'build', recipe, startSec: 56, dropSec: 64 })
    b.onState(st())
    expect(leds).toContainEqual([0x97, 0x51, 0x7f])
    vi.advanceTimersByTime(250)
    b.onState(st())
    expect(leds).toContainEqual([0x97, 0x51, 0x00])
    leds.length = 0
    b.onState(st({ positionSec: 56 }))
    expect(leds).toContainEqual([0x97, 0x51, 0x7f])
    midi(0x90, 0x69, 0x7f)
    midi(0x97, 0x44, 0x7f)
    expect(sent.at(-1)).toMatchObject({ type: 'fx', fx: { kind: 'brake', beats: 1 } })
    midi(0x97, 0x44, 0x00)
    expect(sent.at(-1)).toMatchObject({ type: 'fx', fx: { kind: null } })
    expect(perf.builds.view(0).armed?.recipe).toEqual(recipe)
    b.onState(st({ positionSec: 64 }))
    expect(leds).toContainEqual([0x97, 0x51, 0x00])
  })

  test('lights follow state and only changes are sent', () => {
    b.onState(st({ playing: true }))
    expect(leds).toEqual([[0x90, 0x0b, 0x7f]])
    b.onState(st({ playing: true }))
    expect(leds).toHaveLength(1)
    b.onState(st())
    expect(leds[1]).toEqual([0x90, 0x0b, 0x00])
  })

  test('all lights are resent after the controller reconnects', () => {
    b.onState(st({ playing: true }))
    leds.length = 0
    b.onConnection(false)
    b.onConnection(true)
    expect(new Set(leds.map(([s, n]) => `${s} ${n}`)).size).toBe(leds.length)
    expect(leds).toContainEqual([0x90, 0x0b, 0x7f])
    expect(leds).toContainEqual([0x91, 0x0b, 0x00])
    expect(leds).toContainEqual([0x90, 0x0c, 0x7f])
  })

  test('a held jog is released if the controller disconnects', () => {
    b.handle({ type: 'jogTouch', deck: 0, down: true })
    b.onConnection(false)
    expect(sent[sent.length - 1]).toEqual({ type: 'scratchEnd', deck: 0 })
  })
})
