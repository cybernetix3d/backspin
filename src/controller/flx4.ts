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
//   Master cue         96 63                   From the DDJ-400; seen. Light: same bytes
//
// Performance controls. From Mixxx unless marked; "seen" = recorded from Tim's unit.
//   Shift+cue          90 48       91 48       back to the start
//   Beat Sync          90 58       91 58       seen. Light: same bytes
//   Shift+Beat Sync    90 60       91 60       tempo range
//   Loop in, out       90 10, 11   91 10, 11   seen. Light: same bytes
//   4 beat/exit        90 4D       91 4D       seen. Light: same bytes
//   Loop half, double  90 51, 53   91 51, 53   seen
//   Pad mode buttons   90 1B hot cue, 1E pad FX 1, 20 beat jump, 6D beat loop (91 for deck 2)
//   Pads               97          99          seen. 00-07 hot cue, 10-17 pad FX, 20-27 jump, 60-67 loop
//                                               40-47 BUILD held FX, 50-57 PAD FX 2 programmed builds
//   Pads with shift    98          9A          same numbers. Light: same bytes
//   Beat FX on/off     94 47, 95 47            seen. Light: same bytes
//   Beat FX select     94 63 (shift 94 64)     seen
//   Beat FX < and >    94 4A, 94 4B            seen
//   Beat FX channel    94 10       95 11       seen; 7F = that deck is switched in
//   Beat FX level      B4 02 + 22              seen, 14-bit
//   Smart Fader        96 01                   GUESS: this code was seen but not matched to a button
//   Smart CFX          96 00                   GUESS
//
//   Level knobs        B6 08 master, 0D headphones, 05 mic. Shown only: the hardware acts on them
import type { ChannelKnob, SharedKnob } from '../shared/mixer'
import type { DeckId } from '../shared/types'
import type { PadMode } from './performance'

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
  | {
      type: 'toStart' | 'sync' | 'tempoRange' | 'loopIn' | 'loopOut' | 'loopToggle'
      deck: DeckId
      down: boolean
    }
  | { type: 'loopScale'; deck: DeckId; by: 0.5 | 2; down: boolean }
  | { type: 'padMode'; deck: DeckId; mode: PadMode; down: boolean }
  | { type: 'pad'; deck: DeckId; mode: PadMode; index: number; down: boolean; shift: boolean }
  | { type: 'fxToggle' | 'smartFader' | 'smartCfx'; down: boolean }
  | { type: 'fxSelect' | 'fxBeats'; step: 1 | -1; down: boolean }
  | { type: 'fxDeck'; deck: DeckId; on: boolean }
  | { type: 'browseTurn'; ticks: number }
  | { type: 'browsePress'; down: boolean }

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

const DECK_BUTTONS: Record<
  number,
  'toStart' | 'sync' | 'tempoRange' | 'loopIn' | 'loopOut' | 'loopToggle'
> = {
  0x10: 'loopIn',
  0x11: 'loopOut',
  0x48: 'toStart',
  0x4d: 'loopToggle',
  0x58: 'sync',
  0x60: 'tempoRange'
}
/** The four mode buttons, and with SHIFT held the four modes printed under them. */
const PAD_MODE_NOTES: Record<number, PadMode> = {
  0x1b: 'hotcue',
  0x1e: 'padfx',
  0x20: 'beatjump',
  0x22: 'sampler',
  // KEYBOARD on the FLX4; BUILD here.
  0x69: 'build',
  0x6b: 'padfx2',
  0x6d: 'beatloop',
  0x6f: 'keyshift'
}
/** Pads send a different block of eight notes in each mode. */
const PAD_BANKS: Record<number, PadMode> = {
  0x00: 'hotcue',
  0x10: 'padfx',
  0x20: 'beatjump',
  0x30: 'sampler',
  0x40: 'build',
  0x50: 'padfx2',
  0x60: 'beatloop',
  0x70: 'keyshift'
}

const CHANNEL_CC: Record<number, ChannelKnob> = {
  0x04: 'trim',
  0x07: 'high',
  0x0b: 'mid',
  0x0f: 'low',
  0x13: 'fader'
}
const FX_DEPTH = 0x402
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
    if (channel === 4 && (a === 0x02 || a === 0x22)) {
      if (a === 0x02) this.coarse.set(FX_DEPTH, v)
      const msb = this.coarse.get(FX_DEPTH)
      if (a === 0x02 || msb === undefined) return null
      return { type: 'sharedKnob', knob: 'fxDepth', value: ((msb << 7) | v) / 16383 }
    }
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
        if (a === 0x51 || a === 0x53)
          return { type: 'loopScale', deck, by: a === 0x51 ? 0.5 : 2, down }
        if (a in DECK_BUTTONS) return { type: DECK_BUTTONS[a], deck, down }
        if (a in PAD_MODE_NOTES) return { type: 'padMode', deck, mode: PAD_MODE_NOTES[a], down }
        return null
      }
      if (channel >= 7 && channel <= 10) {
        const mode = PAD_BANKS[a & 0xf8]
        if (mode === undefined) return null
        const deck: DeckId = channel <= 8 ? 0 : 1
        return { type: 'pad', deck, mode, index: a & 0x07, down, shift: channel % 2 === 0 }
      }
      if (channel === 4 || channel === 5) {
        if (a === 0x47) return { type: 'fxToggle', down }
        if (a === 0x63 || a === 0x64) return { type: 'fxSelect', step: a === 0x63 ? 1 : -1, down }
        if (a === 0x4a || a === 0x4b) return { type: 'fxBeats', step: a === 0x4b ? 1 : -1, down }
        if (channel === 4 && a === 0x10) return { type: 'fxDeck', deck: 0, on: down }
        if (channel === 5 && a === 0x11) return { type: 'fxDeck', deck: 1, on: down }
      }
      if (channel === 6) {
        if (a === 0x46) return down ? { type: 'load', deck: 0 } : null
        if (a === 0x47) return down ? { type: 'load', deck: 1 } : null
        if (a === 0x41) return { type: 'browsePress', down }
        if (a === 0x00) return { type: 'smartCfx', down }
        if (a === 0x01) return { type: 'smartFader', down }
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

/** What each light should show. The last entry of each is 7F for on, 00 for off. */
export interface Lights {
  play: boolean
  cue: boolean
  phones: boolean
  sync: boolean
  loopIn: boolean
  looping: boolean
  hotCues: boolean[]
  buildPad: number
  loopPad: number
}

const light = (status: number, note: number, on: boolean): number[] => [
  status,
  note,
  on ? 0x7f : 0x00
]

export function encodeDeckLights(deck: DeckId, l: Lights): number[][] {
  const button = 0x90 | deck
  const pads = deck === 0 ? [0x97, 0x98] : [0x99, 0x9a]
  const out = [
    light(button, NOTE_PLAY, l.play),
    light(button, NOTE_CUE, l.cue),
    light(button, NOTE_PHONES, l.phones),
    light(button, 0x58, l.sync),
    light(button, 0x10, l.looping || l.loopIn),
    light(button, 0x11, l.looping),
    light(button, 0x4d, l.looping)
  ]
  for (const status of pads) {
    for (let i = 0; i < 8; i++) {
      out.push(light(status, i, l.hotCues[i]), light(status, 0x60 + i, l.loopPad === i))
      out.push(light(status, 0x10 + i, true), light(status, 0x20 + i, true))
      out.push(light(status, 0x40 + i, true), light(status, 0x50 + i, l.buildPad === i))
    }
  }
  return out
}

/** The lights that belong to neither deck. */
export function encodeSharedLights(l: {
  master: boolean
  fx: boolean
  smartFader: boolean
  smartCfx: boolean
}): number[][] {
  return [
    light(0x96, NOTE_PHONES_MASTER, l.master),
    light(0x94, 0x47, l.fx),
    light(0x95, 0x47, l.fx),
    light(0x96, 0x01, l.smartFader),
    light(0x96, 0x00, l.smartCfx)
  ]
}

/** The row of level lights beside a channel fader; `level` is 0 to 1. */
export function encodeMeter(deck: DeckId, level: number): number[] {
  return [0xb0 | deck, 0x02, Math.round(Math.min(1, Math.max(0, level)) * 127)]
}
