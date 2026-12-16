import { describe, expect, test } from 'vitest'
import { encodeLed, Flx4Decoder, JOG_TICKS_PER_REV } from '../../src/controller/flx4'

const d = (bytes: number[], dec = new Flx4Decoder()) => dec.decode(new Uint8Array(bytes))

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

describe('encodeLed', () => {
  test('play and cue lights on each deck', () => {
    expect(encodeLed({ type: 'play', deck: 0 }, true)).toEqual([0x90, 0x0b, 0x7f])
    expect(encodeLed({ type: 'play', deck: 0 }, false)).toEqual([0x90, 0x0b, 0x00])
    expect(encodeLed({ type: 'play', deck: 1 }, true)).toEqual([0x91, 0x0b, 0x7f])
    expect(encodeLed({ type: 'play', deck: 1 }, false)).toEqual([0x91, 0x0b, 0x00])
    expect(encodeLed({ type: 'cue', deck: 1 }, true)).toEqual([0x91, 0x0c, 0x7f])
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

  test('a fine message with no coarse one before it is ignored, as are the level knobs', () => {
    expect(send([0xb0, 0x24, 5])).toBeNull()
    expect(send([0xb6, 0x08, 5], [0xb6, 0x28, 5])).toBeNull()
  })

  test('headphone buttons and their lights', () => {
    expect(send([0x91, 0x54, 0x7f])).toEqual({ type: 'phones', deck: 1, down: true })
    expect(encodeLed({ type: 'phones', deck: 1 }, true)).toEqual([0x91, 0x54, 0x7f])
  })
})
