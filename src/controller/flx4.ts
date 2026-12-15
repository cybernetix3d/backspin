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
import type { DeckId } from '../shared/types'

export type ControlEvent =
  | { type: 'play' | 'cue' | 'shift' | 'jogTouch'; deck: DeckId; down: boolean }
  /** Signed ticks: positive is clockwise. */
  | { type: 'jogTurn'; deck: DeckId; surface: 'top' | 'side'; ticks: number }
  /** 0 = fader at the top (slowest), 1 = at the bottom (fastest). */
  | { type: 'tempo'; deck: DeckId; fader01: number }
  | { type: 'load'; deck: DeckId }
  | { type: 'browseTurn'; ticks: number }
  | { type: 'browsePress'; down: boolean }

export type Led = { type: 'play' | 'cue'; deck: DeckId }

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

export class Flx4Decoder {
  /** Coarse tempo byte per deck, waiting for its fine byte. */
  private readonly tempoMsb: [number, number] = [0x40, 0x40]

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
        if (a === NOTE_JOG_TOUCH) return { type: 'jogTouch', deck, down }
        return null
      }
      if (channel === 6) {
        if (a === 0x46) return down ? { type: 'load', deck: 0 } : null
        if (a === 0x47) return down ? { type: 'load', deck: 1 } : null
        if (a === 0x41) return { type: 'browsePress', down }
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
        return null
      }
      if (channel === 6 && a === 0x40) {
        const ticks = v < 0x40 ? v : v - 0x80
        return ticks === 0 ? null : { type: 'browseTurn', ticks }
      }
    }
    return null
  }
}

export function encodeLed(led: Led, on: boolean): number[] {
  return [0x90 | led.deck, led.type === 'play' ? NOTE_PLAY : NOTE_CUE, on ? 0x7f : 0x00]
}
