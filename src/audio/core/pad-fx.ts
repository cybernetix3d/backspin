import type { FxKind } from '../../shared/fx'

/** How much of the deck's sound is kept, so a roll or brake can reach back into it. */
const HISTORY_SEC = 6
/** The longest roll: 4 beats at 50 BPM. */
const MAX_LOOP_SEC = 4.8
/** Going in and out of an effect is cross-faded over this long, so it never clicks. */
const FADE_SEC = 0.005
/** Each time a roll goes round, its end is cross-faded into its start over this long. */
const WRAP_SEC = 0.003
const DEFAULT_BPM = 120
/** The brake's last third fades to nothing, as a slowing record goes quiet. */
const BRAKE_FADE = 3

type PadKind = 'roll' | 'brake'

/**
 * The pad effects that play the deck's own recent sound back, while the track carries on
 * underneath (slip): roll repeats the last few beats, brake slows the sound to a stop like
 * a turntable switched off. When either ends, the deck is heard from where it is now.
 *
 * The deck's sound is kept in a ring before the EQ, so EQ and filter still act on the
 * effect. `run` never allocates.
 */
export class PadFx {
  private rate = 1
  private size = 1
  private wrap = 1
  private maxLoop = 1
  private fadeStep = 1
  /**
   * Per channel: the ring (`size` frames), then the roll being played: `wrap` frames from
   * just before it (to cross-fade the end into), then the loop itself.
   */
  private hl = new Float32Array(1)
  private hr = new Float32Array(1)
  /** Where the next frame goes in the ring. */
  private w = 0

  private wanted: PadKind | null = null
  private beats = 1
  private bpm = DEFAULT_BPM
  private restart = false
  /** The effect being heard, possibly fading out. */
  private kind: PadKind | null = null
  /** 0 = the deck as it is, 1 = the effect. */
  private mix = 0

  private loopLen = 1
  private at = 0

  /** How far the brake's read point is behind the newest sound, in frames. */
  private lag = 0
  /** The brake's speed, 1 = normal, and how much it drops each frame. */
  private v = 1
  private dv = 0

  constructor(rate: number) {
    this.setRate(rate)
  }

  /** Allocates. */
  setRate(rate: number): void {
    if (!(rate > 0)) return
    this.rate = rate
    this.size = Math.ceil(HISTORY_SEC * rate)
    this.wrap = Math.max(1, Math.round(WRAP_SEC * rate))
    this.maxLoop = Math.ceil(MAX_LOOP_SEC * rate)
    this.fadeStep = 1 / (FADE_SEC * rate)
    const total = this.size + this.wrap + this.maxLoop
    this.hl = new Float32Array(total)
    this.hr = new Float32Array(total)
    this.w = 0
    this.kind = null
    this.mix = 0
  }

  set(kind: FxKind | null, beats: number, bpm: number): void {
    const k = kind === 'roll' || kind === 'brake' ? kind : null
    const b = beats > 0 ? beats : 1
    // A new pad, or a different length on the same one, starts again from now.
    if (k !== null && (k !== this.wanted || b !== this.beats)) this.restart = true
    this.wanted = k
    this.beats = b
    this.bpm = bpm > 0 ? bpm : DEFAULT_BPM
  }

  /** In place, on the deck's sound. `speed` is the deck's rate, so beats stay beats. */
  run(l: Float32Array, r: Float32Array, speed: number): void {
    if (this.restart && this.wanted !== null) {
      this.restart = false
      this.begin(this.wanted, Math.min(4, Math.max(0.25, speed)))
    }
    const n = l.length
    const { hl, hr, size } = this
    if (this.kind === null) {
      let w = this.w
      for (let i = 0; i < n; i++) {
        hl[w] = l[i]
        hr[w] = r[i]
        if (++w === size) w = 0
      }
      this.w = w
      return
    }
    const target = this.wanted === this.kind ? 1 : 0
    const step = this.fadeStep
    const roll = this.kind === 'roll'
    let mix = this.mix
    let w = this.w
    for (let i = 0; i < n; i++) {
      hl[w] = l[i]
      hr[w] = r[i]
      let el: number
      let er: number
      if (roll) {
        const len = this.loopLen
        const wrap = this.wrap
        const j = this.at
        const k = size + wrap + j
        el = hl[k]
        er = hr[k]
        if (j >= len - wrap) {
          // The sound just before the loop leads straight into its start.
          const x = (j - (len - wrap) + 0.5) / wrap
          const p = size + j - (len - wrap)
          el = el * (1 - x) + hl[p] * x
          er = er * (1 - x) + hr[p] * x
        }
        if (++this.at >= len) this.at = 0
      } else {
        const v = this.v
        if (v > 0) {
          // Two frames back so the samples either side are already written.
          let q = w - 2 - this.lag
          if (q < 0) q += size
          const i1 = Math.floor(q)
          const f = q - i1
          const i0 = i1 === 0 ? size - 1 : i1 - 1
          const i2 = i1 + 1 === size ? 0 : i1 + 1
          const i3 = i2 + 1 === size ? 0 : i2 + 1
          const g = v * BRAKE_FADE < 1 ? v * BRAKE_FADE : 1
          el = cubic(hl[i0], hl[i1], hl[i2], hl[i3], f) * g
          er = cubic(hr[i0], hr[i1], hr[i2], hr[i3], f) * g
          this.lag += 1 - v
          this.v = v - this.dv
        } else {
          el = 0
          er = 0
        }
      }
      if (mix !== target) mix = target > mix ? Math.min(1, mix + step) : Math.max(0, mix - step)
      l[i] += (el - l[i]) * mix
      r[i] += (er - r[i]) * mix
      if (++w === size) w = 0
    }
    this.w = w
    this.mix = mix
    if (mix === 0 && target === 0) this.kind = null
  }

  private begin(kind: PadKind, speed: number): void {
    this.kind = kind
    const beatFrames = ((60 / this.bpm) * this.rate) / speed
    const frames = this.beats * beatFrames
    if (kind === 'roll') {
      const len = Math.max(4 * this.wrap, Math.min(this.maxLoop, Math.round(frames)))
      this.loopLen = len
      this.at = 0
      // Copy the last `len` frames, and the `wrap` before them, out of the ring.
      const { hl, hr, size } = this
      const count = len + this.wrap
      let from = this.w - count
      if (from < 0) from += size
      const first = Math.min(count, size - from)
      hl.copyWithin(size, from, from + first)
      hr.copyWithin(size, from, from + first)
      if (first < count) {
        hl.copyWithin(size + first, 0, count - first)
        hr.copyWithin(size + first, 0, count - first)
      }
    } else {
      // The read point falls behind by half the stopping time; keep that inside the ring.
      const stop = Math.max(1, Math.min(frames, this.size - 8))
      this.lag = 0
      this.v = 1
      this.dv = 1 / stop
    }
  }
}

/** Catmull-Rom interpolation between p1 and p2. */
function cubic(p0: number, p1: number, p2: number, p3: number, f: number): number {
  const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3
  const b = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3
  const c = -0.5 * p0 + 0.5 * p2
  return ((a * f + b) * f + c) * f + p1
}
