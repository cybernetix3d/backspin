// Knob and fader positions (0 to 1) to sound levels.

/** The centre click is not exactly 0.5 on the hardware, so a little either side counts as centre. */
const CENTRE = 0.02
const END = 0.01
const TRIM_MAX_DB = 9
const EQ_MAX_DB = 6

/** -1 fully left, 0 anywhere near the centre click, 1 fully right. */
export function fromCentre(pos: number): number {
  const d = pos - 0.5
  const size = Math.abs(d)
  if (size <= CENTRE) return 0
  return Math.sign(d) * Math.min(1, (size - CENTRE) / (0.5 - CENTRE))
}

function centredGain(pos: number, maxDb: number): number {
  const d = fromCentre(pos)
  return d >= 0 ? 10 ** ((d * maxDb) / 20) : (1 + d) * (1 + d)
}

export const trimGain = (pos: number): number => centredGain(pos, TRIM_MAX_DB)
export const eqGain = (pos: number): number => centredGain(pos, EQ_MAX_DB)

export function faderGain(pos: number): number {
  if (pos <= END) return 0
  return pos >= 1 - END ? 1 : pos * pos
}

/** Smooth blend: both decks full in the middle, each fading out towards the far end. */
export function crossfaderGain(pos: number, deck: 0 | 1): number {
  const away = (deck === 0 ? pos - 0.5 : 0.5 - pos) * 2
  if (away <= 0) return 1
  return away >= 1 - END ? 0 : Math.cos((away * Math.PI) / 2)
}

/** Smart Fader: only one deck has bass at a time, changing hands around the middle. */
export function bassSwapGain(pos: number, deck: 0 | 1): number {
  const toB = Math.min(1, Math.max(0, (pos - 0.42) / 0.16))
  return deck === 0 ? 1 - toB : toB
}
