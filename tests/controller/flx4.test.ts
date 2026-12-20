import { describe, expect, test } from 'vitest'
import { encodeDeckLights, Flx4Decoder, JOG_TICKS_PER_REV } from '../../src/controller/flx4'

const d = (bytes: number[], dec = new Flx4Decoder()): ReturnType<Flx4Decoder['decode']> =>
  dec.decode(new Uint8Array(bytes))

describe('Flx4Decoder', () => {
  test('play press and release on each deck', () => {
    expect(d([0x90, 0x0b, 0x7f])).toEqual({ type: 'play', deck: 0, down: true })
    expect(d([0x90, 0x0b, 0x00])).toEqual({ type: 'play', deck: 0, down: false })
    expect(d([0x91, 0x0b, 0x7f])).toEqual({ type: 'play', deck: 1, down: true })
    expect(d([0x91, 0x0b, 0x00])).toEqual({ type: 'play', deck: 1, down: false })
  })

  test('cue, shift and jog touch', () => {
    expect(d([0x90, 0x0c, 0x7f])).toEqual({ type: 'cue', deck: 0, down: true })
    expect(d([0x91, 0x0c, 0x00])).toEqual({ type: 'cue', deck: 1, down: false })
    expect(d([0x91, 0x3f, 0x7f])).toEqual({ type: 'shift', deck: 1, down: true })
    expect(d([0x90, 0x36, 0x7f])).toEqual({ type: 'jogTouch', deck: 0, down: true })
    expect(d([0x91, 0x36, 0x00])).toEqual({ type: 'jogTouch', deck: 1, down: false })
  })

  test('a note-off status counts as a release', () => {
    expect(d([0x80, 0x0b, 0x40])).toEqual({ type: 'play', deck: 0, down: false })
  })

  test('jog turns on top and side, both directions', () => {
    expect(d([0xb0, 0x22, 0x41])).toEqual({ type: 'jogTurn', deck: 0, surface: 'top', ticks: 1 })
    expect(d([0xb0, 0x22, 0x3f])).toEqual({ type: 'jogTurn', deck: 0, surface: 'top', ticks: -1 })
    expect(d([0xb1, 0x21, 0x41])).toEqual({ type: 'jogTurn', deck: 1, surface: 'side', ticks: 1 })
    expect(d([0xb1, 0x21, 0x3f])).toEqual({ type: 'jogTurn', deck: 1, surface: 'side', ticks: -1 })
    expect(d([0xb0, 0x21, 0x45])).toEqual({ type: 'jogTurn', deck: 0, surface: 'side', ticks: 5 })
    expect(d([0xb0, 0x21, 0x40])).toBeNull() // no movement
  })

  test('tempo joins the coarse and fine bytes', () => {
    const dec = new Flx4Decoder()
    // The fader sends 0 at the top (slow end) and 16383 at the bottom (fast end).
    expect(d([0xb0, 0x00, 0x00], dec)).toBeNull()
    const slow = d([0xb0, 0x20, 0x00], dec)
    expect(slow).toMatchObject({ type: 'tempo', deck: 0 })
    expect((slow as { fader01: number }).fader01).toBeCloseTo(0, 4)

    d([0xb0, 0x00, 0x7f], dec)
    const fast = d([0xb0, 0x20, 0x7f], dec) as { fader01: number }
    expect(fast.fader01).toBeCloseTo(1, 4)

    d([0xb1, 0x00, 0x40], dec)
    const mid = d([0xb1, 0x20, 0x00], dec) as { fader01: number; deck: number }
    expect(mid.deck).toBe(1)
    expect(Math.abs(mid.fader01 - 0.5)).toBeLessThan(1 / 16383)
  })

  test('each deck keeps its own coarse tempo byte', () => {
    const dec = new Flx4Decoder()
    d([0xb0, 0x00, 0x7f], dec)
    d([0xb1, 0x00, 0x00], dec)
    expect((d([0xb0, 0x20, 0x7f], dec) as { fader01: number }).fader01).toBeCloseTo(1, 4)
  })

  test('load buttons and browse', () => {
    expect(d([0x96, 0x46, 0x7f])).toEqual({ type: 'load', deck: 0 })
    expect(d([0x96, 0x47, 0x7f])).toEqual({ type: 'load', deck: 1 })
    expect(d([0x96, 0x46, 0x00])).toBeNull()
    expect(d([0xb6, 0x40, 0x01])).toEqual({ type: 'browseTurn', ticks: 1 })
    expect(d([0xb6, 0x40, 0x7f])).toEqual({ type: 'browseTurn', ticks: -1 })
    expect(d([0x96, 0x41, 0x7f])).toEqual({ type: 'browsePress', down: true })
  })

  test('unknown and malformed messages return null', () => {
    expect(d([0x90, 0x7a, 0x7f])).toBeNull()
    expect(d([0xf8])).toBeNull()
    expect(d([])).toBeNull()
    expect(d([0x90, 0x0b])).toBeNull()
  })
})

describe('encodeDeckLights', () => {
  const off = { play: false, cue: false, phones: false, sync: false, loopIn: false, looping: false, hotCues: Array(8).fill(false), loopPad: -1, buildPad: -1 }
  test('each light uses the same bytes as its button', () => {
    expect(encodeDeckLights(0, { ...off, play: true })).toContainEqual([0x90, 0x0b, 0x7f])
    expect(encodeDeckLights(1, off)).toContainEqual([0x91, 0x0b, 0x00])
    expect(encodeDeckLights(1, { ...off, cue: true })).toContainEqual([0x91, 0x0c, 0x7f])
    expect(encodeDeckLights(1, { ...off, phones: true })).toContainEqual([0x91, 0x54, 0x7f])
    expect(encodeDeckLights(0, { ...off, sync: true })).toContainEqual([0x90, 0x58, 0x7f])
    const pads = encodeDeckLights(1, { ...off, hotCues: [true, ...Array(7).fill(false)], loopPad: 4, buildPad: 2 })
    expect(pads).toContainEqual([0x99, 0x00, 0x7f])
    expect(pads).toContainEqual([0x99, 0x01, 0x00])
    expect(pads).toContainEqual([0x99, 0x64, 0x7f])
    expect(pads).toContainEqual([0x99, 0x41, 0x7f])
    expect(pads).toContainEqual([0x99, 0x51, 0x00])
    expect(pads).toContainEqual([0x99, 0x52, 0x7f])
    expect(pads).toContainEqual([0x9a, 0x52, 0x7f])
  })
})

describe('performance controls', () => {
  test('pads carry their deck, mode, number and shift', () => {
    expect(d([0x97, 0x02, 0x7f])).toEqual({ type: 'pad', deck: 0, mode: 'hotcue', index: 2, down: true, shift: false })
    expect(d([0x9a, 0x07, 0x7f])).toEqual({ type: 'pad', deck: 1, mode: 'hotcue', index: 7, down: true, shift: true })
    expect(d([0x99, 0x64, 0x00])).toEqual({ type: 'pad', deck: 1, mode: 'beatloop', index: 4, down: false, shift: false })
    expect(d([0x97, 0x30, 0x7f])).toEqual({ type: 'pad', deck: 0, mode: 'sampler', index: 0, down: true, shift: false })
    expect(d([0x97, 0x41, 0x7f])).toMatchObject({ mode: 'build', index: 1 })
    expect(d([0x97, 0x52, 0x7f])).toMatchObject({ mode: 'padfx2', index: 2 })
    expect(d([0x97, 0x73, 0x7f])).toMatchObject({ mode: 'keyshift', index: 3 })
  })
  test('the mode buttons, and with SHIFT the modes under them', () => {
    expect(d([0x90, 0x22, 0x7f])).toEqual({ type: 'padMode', deck: 0, mode: 'sampler', down: true })
    expect(d([0x91, 0x69, 0x7f])).toEqual({ type: 'padMode', deck: 1, mode: 'build', down: true })
    expect(d([0x90, 0x6b, 0x7f])).toMatchObject({ mode: 'padfx2' })
    expect(d([0x90, 0x6f, 0x7f])).toMatchObject({ mode: 'keyshift' })
  })
  test('sync, loops and effects', () => {
    expect(d([0x91, 0x58, 0x7f])).toEqual({ type: 'sync', deck: 1, down: true })
    expect(d([0x90, 0x53, 0x7f])).toEqual({ type: 'loopScale', deck: 0, by: 2, down: true })
    expect(d([0x94, 0x4a, 0x7f])).toEqual({ type: 'fxBeats', step: -1, down: true })
    expect(d([0x95, 0x11, 0x00])).toEqual({ type: 'fxDeck', deck: 1, on: false })
  })
})

test('jog resolution is set', () => {
  expect(JOG_TICKS_PER_REV).toBeGreaterThan(0)
})

describe('mixer controls', () => {
  const send = (...msgs: number[][]): unknown => {
    const d = new Flx4Decoder()
    return msgs.map((m) => d.decode(new Uint8Array(m))).at(-1)
  }

  test('channel knobs and faders join their coarse and fine messages', () => {
    const codes = { trim: 0x04, high: 0x07, mid: 0x0b, low: 0x0f, fader: 0x13 }
    for (const deck of [0, 1]) {
      for (const [knob, cc] of Object.entries(codes)) {
        expect(send([0xb0 | deck, cc, 0x7f], [0xb0 | deck, cc + 0x20, 0x7f])).toEqual({ type: 'knob', deck, knob, value: 1 })
        expect(send([0xb0 | deck, cc, 0], [0xb0 | deck, cc + 0x20, 0])).toEqual({ type: 'knob', deck, knob, value: 0 })
      }
    }
  })

  test('filters, crossfader and headphone mix come on the shared channel', () => {
    expect(send([0xb6, 0x17, 0], [0xb6, 0x37, 0])).toEqual({ type: 'knob', deck: 0, knob: 'filter', value: 0 })
    expect(send([0xb6, 0x18, 0], [0xb6, 0x38, 0])).toEqual({ type: 'knob', deck: 1, knob: 'filter', value: 0 })
    expect(send([0xb6, 0x1f, 0x7f], [0xb6, 0x3f, 0x7f])).toEqual({ type: 'sharedKnob', knob: 'crossfader', value: 1 })
    expect(send([0xb6, 0x0c, 0x7f], [0xb6, 0x2c, 0x7f])).toEqual({ type: 'sharedKnob', knob: 'headphoneMix', value: 1 })
  })

  test('a fine message with no coarse one before it is ignored', () => {
    expect(send([0xb0, 0x24, 5])).toBeNull()
  })

  test('headphone buttons', () => {
    expect(send([0x91, 0x54, 0x7f])).toEqual({ type: 'phones', deck: 1, down: true })
  })
})
