// AlphaTheta DDJ-FLX4: MIDI bytes to control events, and lights back.
//
// Values come from Mixxx's Pioneer-DDJ-FLX4 mapping, cross-checked against the
// bytes recorded from Tim's unit in docs/phase0-results.md (recorded bytes win).
//
//   Control            Deck 1      Deck 2      Notes
//   Play/pause         90 0B       91 0B       7F down, 00 up. Light: same bytes
//   Cue                90 0C       91 0C       7F down, 00 up. Light: same bytes
//   Shift              90 3F       91 3F
//   Jog touch (top)    90 36       91 36
//   Jog turn, top      B0 22       B1 22       relative, centre 40
//   Jog turn, side     B0 21       B1 21       relative, centre 40
//   Jog turn, no vinyl B0 23       B1 23       treated as side
//   Tempo fader        B0 00 + 20  B1 00 + 20  14-bit: coarse then fine; 0 = top = slowest
//   Load               96 46       96 47
//   Browse turn        B6 40                   01 = one step right, 7F = one left
//   Browse press       96 41
//
// Mixer, measured on Tim's unit 2026-12-16. All 14-bit: coarse, then fine at +20.
//   Trim               B0 04       B1 04
//   EQ high, mid, low  B0 07 0B 0F B1 07 0B 0F
//   Channel fader      B0 13       B1 13
//   Filter (CFX)       B6 17       B6 18
//   Crossfader         B6 1F
//   Headphone mix      B6 0C
//   Headphone cue      90 54       91 54       From Mixxx. Light: same bytes
//   Level lights       B0 02       B1 02       From Mixxx. Output only, 0 to 7F
//   Master cue         96 63                   From the DDJ-400, not yet seen. Light: same bytes
//   Level knobs        B6 08 master, 0D headphones, 05 mic. Shown only: the hardware acts on them
import type { ChannelKnob, SharedKnob } from '../shared/mixer'
import type { DeckId } from '../shared/types'

export type ControlEvent =
  | { type: 'play' | 'cue' | 'shift' | 'jogTouch'; deck: DeckId; down: boolean }
  /** Signed ticks: positive is clockwise. */
  | { type: 'jogTurn'; deck: DeckId; surface: 'top' | 'side'; ticks: number }
  /** 0 = fader at the top (slowest), 1 = at the bottom (fastest). */
  | { type: 'tempo'; deck: DeckId; fader01: number }
  | { type: 'load'; deck: DeckId }
  /** 0 = fully left or down, 1 = fully right or up. */
  | { type: 'knob'; deck: DeckId; knob: ChannelKnob; value: number }
  | { type: 'sharedKnob'; knob: SharedKnob; value: number }
  | { type: 'phones'; deck: DeckId; down: boolean }
  | { type: 'phonesMaster'; down: boolean }
  | { type: 'browseTurn'; ticks: number }
  | { type: 'browsePress'; down: boolean }

export type Led = { type: 'play' | 'cue' | 'phones'; deck: DeckId }

/**
 * Jog top ticks in one full turn. 720 is what Mixxx uses; measured 717 over
 * 5 turns on Tim's unit, 2026-12-15. The edge gives about 800 a turn, but it
 * only drives nudge (by speed) and paused stepping, where that does not matter.
 */
export const JOG_TICKS_PER_REV = 720

/**
 * The fader reports 0 at the top (slow end) and 16383 at the bottom (fast end).
 * Confirmed on Tim's unit, 2026-12-14.
 */
const TEMPO_ZERO_IS_FAST = false

const NOTE_PLAY = 0x0b
const NOTE_CUE = 0x0c
const NOTE_SHIFT = 0x3f
const NOTE_JOG_TOUCH = 0x36
const NOTE_PHONES = 0x54
const NOTE_PHONES_MASTER = 0x63

const CHANNEL_CC: Record<number, ChannelKnob> = {
  0x04: 'trim',
  0x07: 'high',
  0x0b: 'mid',
  0x0f: 'low',
  0x13: 'fader'
}
type SharedCc = { knob: SharedKnob } | { knob: 'filter'; deck: DeckId }
const SHARED_CC: Record<number, SharedCc> = {
  0x05: { knob: 'micLevel' },
  0x08: { knob: 'masterLevel' },
  0x0c: { knob: 'headphoneMix' },
  0x0d: { knob: 'headphoneLevel' },
  0x17: { knob: 'filter', deck: 0 },
  0x18: { knob: 'filter', deck: 1 },
  0x1f: { knob: 'crossfader' }
}

export class Flx4Decoder {
  /** Coarse tempo byte per deck, waiting for its fine byte. */
  private readonly tempoMsb: [number, number] = [0x40, 0x40]

  /** Coarse byte per mixer control, keyed by channel and number, waiting for its fine byte. */
  private readonly coarse = new Map<number, number>()

  private mixerKnob(channel: number, a: number, v: number): ControlEvent | null {
    const cc = a & 0x1f
    const own = channel <= 1 ? CHANNEL_CC[cc] : undefined
    const shared = channel === 6 ? SHARED_CC[cc] : undefined
    if (a > 0x3f || (own === undefined && shared === undefined)) return null
    const key = (channel << 8) | cc
    if (a < 0x20) {
      this.coarse.set(key, v)
      return null
    }
    const msb = this.coarse.get(key)
    if (msb === undefined) return null
    const value = ((msb << 7) | v) / 16383
    if (own !== undefined) return { type: 'knob', deck: channel as DeckId, knob: own, value }
    if (shared === undefined) return null
    return shared.knob === 'filter'
      ? { type: 'knob', deck: shared.deck, knob: 'filter', value }
      : { type: 'sharedKnob', knob: shared.knob, value }
  }

  decode(msg: Uint8Array): ControlEvent | null {
    if (msg.length < 3) return null
    const kind = msg[0] & 0xf0
    const channel = msg[0] & 0x0f
    const a = msg[1]
    const v = msg[2]

    if (kind === 0x90 || kind === 0x80) {
      const down = kind === 0x90 && v > 0
      if (channel <= 1) {
        const deck = channel as DeckId
        if (a === NOTE_PLAY) return { type: 'play', deck, down }
        if (a === NOTE_CUE) return { type: 'cue', deck, down }
        if (a === NOTE_SHIFT) return { type: 'shift', deck, down }
        if (a === NOTE_PHONES) return { type: 'phones', deck, down }
        if (a === NOTE_JOG_TOUCH) return { type: 'jogTouch', deck, down }
        return null
      }
      if (channel === 6) {
        if (a === 0x46) return down ? { type: 'load', deck: 0 } : null
        if (a === 0x47) return down ? { type: 'load', deck: 1 } : null
        if (a === 0x41) return { type: 'browsePress', down }
        if (a === NOTE_PHONES_MASTER) return { type: 'phonesMaster', down }
      }
      return null
    }

    if (kind === 0xb0) {
      if (channel <= 1) {
        const deck = channel as DeckId
        if (a === 0x21 || a === 0x22 || a === 0x23) {
          const ticks = v - 0x40
          if (ticks === 0) return null
          return { type: 'jogTurn', deck, surface: a === 0x22 ? 'top' : 'side', ticks }
        }
        if (a === 0x00) {
          this.tempoMsb[deck] = v
          return null
        }
        if (a === 0x20) {
          const raw = ((this.tempoMsb[deck] << 7) | v) / 16383
          return { type: 'tempo', deck, fader01: TEMPO_ZERO_IS_FAST ? 1 - raw : raw }
        }
        return this.mixerKnob(channel, a, v)
      }
      if (channel === 6 && a === 0x40) {
        const ticks = v < 0x40 ? v : v - 0x80
        return ticks === 0 ? null : { type: 'browseTurn', ticks }
      }
      return this.mixerKnob(channel, a, v)
    }
    return null
  }
}

export function encodeLed(led: Led, on: boolean): number[] {
  const note = { play: NOTE_PLAY, cue: NOTE_CUE, phones: NOTE_PHONES }[led.type]
  return [0x90 | led.deck, note, on ? 0x7f : 0x00]
}

/** The light on the master's headphone button. */
export function encodeMasterCue(on: boolean): number[] {
  return [0x96, NOTE_PHONES_MASTER, on ? 0x7f : 0x00]
}

/** The row of level lights beside a channel fader; `level` is 0 to 1. */
export function encodeMeter(deck: DeckId, level: number): number[] {
  return [0xb0 | deck, 0x02, Math.round(Math.min(1, Math.max(0, level)) * 127)]
}
