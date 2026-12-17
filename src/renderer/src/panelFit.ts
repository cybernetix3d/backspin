// How the drawn panels (pads, transport and mixer) fit whatever room their panel has, so
// they grow and spread out as a panel is made bigger.

/** The mode keys above the pads: hot cue, pad FX, beat jump, beat loop and build. */
const MODE_COUNT = 4

export interface PadLayout {
  gap: number
  left: number
  top: number
  padW: number
  padH: number
  modeW: number
  modeH: number
  padFont: number
  modeFont: number
  radius: number
}

const clamp = (lo: number, v: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/**
 * Where the mode keys and the 8 pads go in a panel of this size, in screen pixels.
 * The pads grow with the panel, staying between a little taller than wide and twice as
 * wide as tall, like the pads on a controller; the block sits in the middle.
 */
export function padLayout(w: number, h: number): PadLayout {
  const gap = clamp(6, Math.min(w, h * 2) * 0.014, 12)
  const modeH = clamp(20, h * 0.13, 34)
  let padH = (h - modeH - 2 * gap) / 2
  let padW = (w - 3 * gap) / 4
  padW = Math.max(1, Math.min(padW, padH * 2))
  padH = Math.max(1, Math.min(padH, padW * 1.15))
  const width = 4 * padW + 3 * gap
  const height = modeH + gap + 2 * padH + gap
  const left = (w - width) / 2
  const top = (h - height) / 2
  const modeW = (width - (MODE_COUNT - 1) * 6) / MODE_COUNT
  return {
    gap,
    left,
    top,
    padW,
    padH,
    modeW,
    modeH,
    padFont: clamp(11, Math.min(padW * 0.22, padH * 0.4), 30),
    modeFont: clamp(6.5, Math.min(modeW * 0.14, modeH * 0.48), 15),
    radius: clamp(4, Math.min(padW, padH) * 0.1, 10)
  }
}

/** Rough width of a capital in the key font, as a share of the font size. */
const CHAR_W = 0.64

/**
 * What a key says and how big, so the words always fit inside it: the full name if it
 * fits at a readable size, otherwise the short name (2026-12-17: narrow pads panels had
 * BEAT JUMP running over the next key).
 */
export function keyLabel(
  long: string,
  short: string,
  keyW: number,
  font: number
): { text: string; font: number } {
  const room = keyW - 8
  const fits = (text: string): number => Math.min(font, room / (text.length * CHAR_W))
  if (fits(long) >= 9 || long === short) return { text: long, font: Math.max(6, fits(long)) }
  return { text: short, font: Math.max(6, fits(short)) }
}

/** Room above the loop keys for their LOOP caption. */
const CAPTION_H = 14

/**
 * Where everything in a deck's transport goes for a panel of this size, in screen pixels.
 * Deck A runs cue and play, the loop keys, then the jog wheel, so the wheel sits by the
 * mixer; deck B is its mirror, as in rekordbox. The tempo fader has a strip of its own
 * beside the mixer (see tempoLayout).
 */
export function transportLayout(w: number, h: number): TransportLayout {
  const gap = clamp(6, w * 0.012, 14)
  // Cue and play sit side by side when the panel is short, one over the other when it is
  // tall or narrow.
  const stacked = h >= 128 || w < 420
  const bigR = stacked ? clamp(14, (h - 14) / 4, 32) : clamp(14, h / 2 - 6, 28)
  const bigW = stacked ? bigR * 2 : bigR * 4 + 10
  const keysLeft = 4 + bigW + gap * 2
  const room = w - 4 - keysLeft
  // The wheel only shows what the track is doing, so a narrow deck gives its room to the keys.
  const showJog = room >= 200
  const jogR = showJog ? Math.max(16, Math.min(h - 6, w * 0.24, 190, room - 150) / 2) : 0
  const keysRight = w - 4 - (showJog ? jogR * 2 + gap * 2 : gap)
  const keysW = Math.max(40, keysRight - keysLeft)
  const rows = h >= 64 + CAPTION_H ? 2 : 1
  const cols = 6 / rows
  const keyGap = 6
  const keyW = Math.min(76, (keysW - (cols - 1) * keyGap) / cols)
  const keyH = Math.min(34, (h - 8 - CAPTION_H - (rows - 1) * keyGap) / rows)
  const blockW = cols * keyW + (cols - 1) * keyGap
  const blockH = rows * keyH + (rows - 1) * keyGap
  const blockTop = CAPTION_H + (h - CAPTION_H - blockH) / 2
  return {
    bigR,
    stacked,
    keys: {
      left: keysLeft + (keysW - blockW) / 2,
      top: blockTop,
      w: keyW,
      h: keyH,
      gap: keyGap,
      cols,
      font: clamp(8, Math.min(keyH * 0.36, keyW * 0.15), 13),
      captionY: blockTop - 5
    },
    jog: { x: w - 4 - gap - jogR, y: h / 2, r: jogR }
  }
}

export interface TransportLayout {
  bigR: number
  stacked: boolean
  keys: {
    left: number
    top: number
    w: number
    h: number
    gap: number
    cols: number
    font: number
    /** Baseline of the LOOP caption over the keys. */
    captionY: number
  }
  jog: { x: number; y: number; r: number }
}

/** The tempo strip's width in screen pixels. */
export const TEMPO_W = 58

/**
 * The tempo strip, which runs the full height of its deck's column beside the mixer: the
 * range key at the top, a long fader, and the pitch read out at the bottom.
 */
export function tempoLayout(
  w: number,
  h: number
): {
  x: number
  rangeY: number
  top: number
  bottom: number
  capW: number
  capH: number
  readoutY: number
} {
  const top = 66
  return {
    x: w / 2,
    rangeY: 38,
    top,
    bottom: Math.max(top + 40, h - 40),
    capW: Math.min(w - 10, 46),
    capH: 20,
    readoutY: h - 14
  }
}

export const WIDE = 420
export const HIGH = 446

/**
 * How much room the mixer gets beyond its drawing, in drawing units. A wide panel spreads
 * its three columns apart; a tall one gives the channel faders a longer throw.
 */
export function mixerSpread(w: number, h: number): { across: number; down: number } {
  if (w / h > WIDE / HIGH) return { across: Math.min(w / (h / HIGH) - WIDE, 260), down: 0 }
  // A tall panel gives the faders a little more throw; past that the drawing just sits in
  // the middle (very long channel faders looked wrong, 2026-12-17).
  return { across: 0, down: Math.min(h / (w / WIDE) - HIGH, 110) }
}
