import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Bindings } from '../../src/controller/bindings'
import { JOG_TICKS_PER_REV } from '../../src/controller/flx4'
import type { DeckState, EngineCommand, EngineState } from '../../src/shared/types'

function deck(over: Partial<DeckState> = {}): DeckState {
  return { loaded: true, playing: false, positionSec: 10, durationSec: 300, cueSec: 0, rate: 1, scratching: false, ...over }
}
function st(a: Partial<DeckState> = {}, b: Partial<DeckState> = {}): EngineState {
  return [deck(a), deck(b)]
}

let sent: EngineCommand[]
let leds: number[][]
let b: Bindings

beforeEach(() => {
  vi.useFakeTimers()
  sent = []
  leds = []
  b = new Bindings((c) => sent.push(c), (bytes) => leds.push(bytes))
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

  test('side turns nudge a playing deck and let go after 50 ms', () => {
    b.onState(st({ playing: true }))
    b.handle({ type: 'jogTurn', deck: 0, surface: 'side', ticks: 5 })
    expect(sent).toEqual([{ type: 'nudge', deck: 0, bend: 0.02 }])
    vi.advanceTimersByTime(30)
    b.handle({ type: 'jogTurn', deck: 0, surface: 'side', ticks: -100 })
    expect(sent[1]).toEqual({ type: 'nudge', deck: 0, bend: -0.2 })
    vi.advanceTimersByTime(30)
    expect(sent).toHaveLength(2) // the timer restarted
    vi.advanceTimersByTime(25)
    expect(sent[2]).toEqual({ type: 'nudge', deck: 0, bend: 0 })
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
    expect(leds).toHaveLength(4)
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
