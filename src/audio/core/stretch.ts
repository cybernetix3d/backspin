/**
 * Changes tempo and pitch separately (WSOLA: waveform-similarity overlap-add).
 *
 * The track is read by a head moving at the speed that gives the wanted pitch. Every
 * SEQUENCE_SEC a new head is started near the deck's real position, so over time the sound
 * keeps up with the tempo. The new head's exact spot is chosen, within SEEK_SEC either way,
 * where the track looks most like what the old head is about to play, and the two are
 * cross-faded over OVERLAP_SEC. Choosing the spot that way is what keeps it from
 * sounding phasey or doubled. Because the whole track is in memory, heads can start
 * anywhere, with no input buffering and no added delay.
 *
 * Settings are those that suit music in SoundTouch, which uses the same method.
 */
const SEQUENCE_SEC = 0.06
const OVERLAP_SEC = 0.01
const SEEK_SEC = 0.012
/** Candidates are first tried this many samples apart, then the best one is refined. */
const COARSE_STEP = 6
/** Every this-many samples are compared in the coarse search (every other one in the fine). */
const COARSE_STRIDE = 4

export class Stretcher {
  /** Output frames between splices. */
  private seq = 1
  /** Output frames of each cross-fade. */
  private overlap = 1
  /** How far either side of the ideal spot a new head may start, in source samples. */
  private seek = 1
  /** Fade-in curve over the overlap; the old head gets 1 minus this. */
  private curve = new Float32Array(1)

  /** The head being heard, in source samples. */
  private a = 0
  /** The head fading out after a splice. */
  private b = 0
  /** Frames into the current cross-fade, or `overlap` when there is none. */
  private faded = 1
  /** Frames until the next splice. */
  private untilSplice = 1

  /** The frame just made. */
  l = 0
  r = 0

  constructor(outRate: number, srcRate: number) {
    this.setRates(outRate, srcRate)
  }

  /** Allocates, so never call it on the audio thread's render path. */
  setRates(outRate: number, srcRate: number): void {
    if (!(outRate > 0)) return
    this.seq = Math.max(2, Math.round(SEQUENCE_SEC * outRate))
    const overlap = Math.max(1, Math.round(OVERLAP_SEC * outRate))
    if (overlap !== this.overlap || this.curve.length !== overlap) {
      this.overlap = overlap
      this.curve = new Float32Array(overlap)
      for (let i = 0; i < overlap; i++)
        this.curve[i] = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / overlap)
    }
    this.seek = Math.max(COARSE_STEP, Math.round(SEEK_SEC * (srcRate > 0 ? srcRate : outRate)))
    this.faded = this.overlap
    this.untilSplice = this.seq
  }

  /** Start again from here with a single head: used after a jump, or when stretching starts. */
  reset(position: number): void {
    this.a = position
    this.b = position
    this.faded = this.overlap
    this.untilSplice = this.seq
  }

  /**
   * Makes one stereo frame into `l` and `r`, then moves on.
   * `pos` is the deck's real position and `step` how far it moves per frame (the tempo);
   * `speed` is how far the heads move per frame (the pitch). All in source samples.
   */
  next(
    left: Float32Array,
    right: Float32Array,
    len: number,
    pos: number,
    step: number,
    speed: number
  ): void {
    if (this.untilSplice <= 0) this.splice(left, right, len, pos, step, speed)
    let l = sample(left, len, this.a)
    let r = sample(right, len, this.a)
    if (this.faded < this.overlap) {
      const w = this.curve[this.faded]
      const v = 1 - w
      l = l * w + sample(left, len, this.b) * v
      r = r * w + sample(right, len, this.b) * v
      this.faded++
      this.b += speed
    }
    this.a += speed
    this.untilSplice--
    this.l = l
    this.r = r
  }

  /** Starts a new head where it best continues the current one, near the deck's real position. */
  private splice(
    left: Float32Array,
    right: Float32Array,
    len: number,
    pos: number,
    step: number,
    speed: number
  ): void {
    const seq = this.seq
    this.untilSplice = seq
    // Heads drift from the real position by (speed - step) per frame. Starting half that
    // drift behind keeps the sound centred on where the deck really is.
    const ideal = pos - ((speed - step) * seq) / 2
    // Compare as much of the track as the cross-fade will play.
    const n = Math.max(32, Math.round(this.overlap * Math.abs(speed)))
    const from = Math.floor(this.a)
    const frac = this.a - from
    let lo = Math.floor(ideal) - this.seek
    let hi = Math.floor(ideal) + this.seek
    if (lo < 0) lo = 0
    if (hi > len - n - 1) hi = len - n - 1
    let best = Math.floor(ideal)
    if (hi > lo && from >= 0 && from + n < len) {
      // Start from the ideal spot so that, in silence, nothing moves.
      if (best < lo) best = lo
      if (best > hi) best = hi
      let score = match(left, right, from, best, n, COARSE_STRIDE)
      for (let c = lo; c <= hi; c += COARSE_STEP) {
        const s = match(left, right, from, c, n, COARSE_STRIDE)
        if (s > score) {
          score = s
          best = c
        }
      }
      const centre = best
      score = match(left, right, from, centre, n, 2)
      const fineLo = Math.max(lo, centre - COARSE_STEP + 1)
      const fineHi = Math.min(hi, centre + COARSE_STEP - 1)
      for (let c = fineLo; c <= fineHi; c++) {
        if (c === centre) continue
        const s = match(left, right, from, c, n, 2)
        if (s > score) {
          score = s
          best = c
        }
      }
    }
    this.b = this.a
    // Keep the old head's fraction so both read the track on the same sample grid.
    this.a = best + frac
    this.faded = 0
  }
}

/**
 * How alike two stretches of the track are (mid channel, compared every `stride` samples):
 * their correlation, divided by the candidate's level so a loud spot does not win just
 * for being loud.
 */
function match(
  left: Float32Array,
  right: Float32Array,
  target: number,
  candidate: number,
  n: number,
  stride: number
): number {
  let xy = 0
  let yy = 0
  for (let k = 0; k < n; k += stride) {
    const x = left[target + k] + right[target + k]
    const y = left[candidate + k] + right[candidate + k]
    xy += x * y
    yy += y * y
  }
  return xy / Math.sqrt(yy + 1e-12)
}

/** The track at a fractional position (Catmull-Rom), silent outside it. */
function sample(buf: Float32Array, len: number, p: number): number {
  const i1 = Math.floor(p)
  if (i1 < 1 || i1 >= len - 2) return i1 >= 0 && i1 < len ? buf[i1] : 0
  const f = p - i1
  const p0 = buf[i1 - 1]
  const p1 = buf[i1]
  const p2 = buf[i1 + 1]
  const p3 = buf[i1 + 2]
  const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3
  const b = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3
  const c = -0.5 * p0 + 0.5 * p2
  return ((a * f + b) * f + c) * f + p1
}
