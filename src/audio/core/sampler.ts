export const SAMPLER_SLOTS = 8
/** The sampler's level when the app starts. */
export const SAMPLER_VOLUME = 0.7
/** Stopping, restarting or replacing a sound fades the old one out over this long, so it never clicks. */
const FADE_SEC = 0.005
/** How quickly the volume follows the knob. */
const GLIDE_SEC = 0.004

/** One playing of a slot's sound. A slot has two, so a restart can fade the old one out. */
class Voice {
  left: Float32Array | null = null
  right: Float32Array | null = null
  len = 0
  /** Source samples per output frame. */
  ratio = 1
  pos = 0
  /** Output frames to wait before starting (a quantised start). */
  wait = 0
  gain = 1
  fading = false
  active = false

  start(from: Slot, wait: number): void {
    this.left = from.left
    this.right = from.right
    this.len = from.len
    this.ratio = from.ratio
    this.pos = 0
    this.wait = wait
    this.gain = 1
    this.fading = false
    this.active = from.left !== null
  }

  /** Takes over another voice's place, fading out from where it is. */
  fadeFrom(v: Voice): void {
    this.left = v.left
    this.right = v.right
    this.len = v.len
    this.ratio = v.ratio
    this.pos = v.pos
    this.wait = v.wait
    this.gain = v.gain
    this.fading = true
    // One still waiting to start has nothing to fade.
    this.active = v.active && v.wait === 0
    v.active = false
  }

  /** Adds into the buffers. Returns false when it has finished. */
  run(outL: Float32Array, outR: Float32Array, fadeStep: number): boolean {
    const left = this.left
    const right = this.right
    if (left === null || right === null) return false
    const n = outL.length
    let i = 0
    if (this.wait > 0) {
      i = Math.min(n, this.wait)
      this.wait -= i
    }
    const len = this.len
    const last = len - 1
    let pos = this.pos
    let gain = this.gain
    for (; i < n; i++) {
      const i1 = Math.floor(pos)
      if (i1 >= len) {
        this.active = false
        break
      }
      const f = pos - i1
      let l: number
      let r: number
      if (f === 0) {
        l = left[i1]
        r = right[i1]
      } else {
        const i0 = i1 > 0 ? i1 - 1 : 0
        const i2 = i1 < last ? i1 + 1 : last
        const i3 = i2 < last ? i2 + 1 : last
        l = cubic(left[i0], left[i1], left[i2], left[i3], f)
        r = cubic(right[i0], right[i1], right[i2], right[i3], f)
      }
      if (this.fading) {
        gain -= fadeStep
        if (gain <= 0) {
          this.active = false
          break
        }
      }
      outL[i] += l * gain
      outR[i] += r * gain
      pos += this.ratio
    }
    this.pos = pos
    this.gain = gain
    return this.active
  }
}

class Slot {
  left: Float32Array | null = null
  right: Float32Array | null = null
  len = 0
  srcRate = 0
  ratio = 1
  readonly main = new Voice()
  readonly tail = new Voice()
}

/**
 * Eight one-shot sounds, mixed into the master after the channel faders and crossfader.
 * `run` is on the audio thread and never allocates (unless the block size changes).
 */
export class Sampler {
  private readonly slots: Slot[] = []
  private outRate = 48000
  private fadeStep = 0
  private glide = 0
  private volume = SAMPLER_VOLUME
  private volumeNow = SAMPLER_VOLUME
  private l = new Float32Array(0)
  private r = new Float32Array(0)
  /** A slot was loaded, emptied, started or finished since `takeChange` was last called. */
  changed = false

  constructor(outRate: number) {
    for (let i = 0; i < SAMPLER_SLOTS; i++) this.slots.push(new Slot())
    this.setRate(outRate)
  }

  setRate(outRate: number): void {
    if (!(outRate > 0)) return
    this.outRate = outRate
    this.fadeStep = 1 / (FADE_SEC * outRate)
    this.glide = 1 - Math.exp(-1 / (outRate * GLIDE_SEC))
    for (const s of this.slots) if (s.srcRate > 0) s.ratio = s.srcRate / outRate
  }

  private slot(i: number): Slot | undefined {
    return Number.isInteger(i) ? this.slots[i] : undefined
  }

  load(i: number, channels: Float32Array[], sampleRate: number): void {
    const s = this.slot(i)
    if (s === undefined || !Array.isArray(channels) || channels.length === 0) return
    if (!(channels[0]?.length > 0) || !(sampleRate > 0)) return
    // Whatever was playing fades out on its own copy of the old sound.
    this.release(s)
    s.left = channels[0]
    s.right = channels.length > 1 ? channels[1] : channels[0]
    s.len = Math.min(s.left.length, s.right.length)
    s.srcRate = sampleRate
    s.ratio = sampleRate / this.outRate
    this.changed = true
  }

  clear(i: number): void {
    const s = this.slot(i)
    if (s === undefined) return
    this.release(s)
    s.left = null
    s.right = null
    s.len = 0
    s.srcRate = 0
    this.changed = true
  }

  /** Plays from the start, after `waitFrames` output frames; a playing slot restarts. */
  play(i: number, waitFrames = 0): void {
    const s = this.slot(i)
    if (s === undefined || s.left === null) return
    this.release(s)
    s.main.start(s, Math.max(0, Math.round(waitFrames)))
    this.changed = true
  }

  stop(i: number): void {
    const s = this.slot(i)
    if (s === undefined || !s.main.active) return
    this.release(s)
    this.changed = true
  }

  setVolume(level: number): void {
    if (Number.isFinite(level)) this.volume = Math.min(1, Math.max(0, level))
  }

  /** Moves the slot's sound to its fading voice. */
  private release(s: Slot): void {
    if (s.main.active) s.tail.fadeFrom(s.main)
  }

  get loaded(): boolean[] {
    return this.slots.map((s) => s.left !== null)
  }
  /** Sounding, or waiting for its beat. */
  get playing(): boolean[] {
    return this.slots.map((s) => s.main.active)
  }

  /** Adds the sampler into the master. */
  run(outL: Float32Array, outR: Float32Array): void {
    const n = outL.length
    if (this.l.length !== n) {
      this.l = new Float32Array(n)
      this.r = new Float32Array(n)
    }
    const l = this.l
    const r = this.r
    let any = false
    for (const s of this.slots) {
      if (!s.main.active && !s.tail.active) continue
      if (!any) {
        l.fill(0)
        r.fill(0)
        any = true
      }
      if (s.main.active && !s.main.run(l, r, this.fadeStep)) this.changed = true
      if (s.tail.active) s.tail.run(l, r, this.fadeStep)
    }
    let v = this.volumeNow
    const target = this.volume
    const glide = this.glide
    if (!any) {
      this.volumeNow = target
      return
    }
    for (let i = 0; i < n; i++) {
      v += (target - v) * glide
      outL[i] += l[i] * v
      outR[i] += r[i] * v
    }
    this.volumeNow = Math.abs(v - target) < 1e-6 ? target : v
  }
}

/** Catmull-Rom interpolation between p1 and p2. */
function cubic(p0: number, p1: number, p2: number, p3: number, f: number): number {
  const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3
  const b = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3
  const c = -0.5 * p0 + 0.5 * p2
  return ((a * f + b) * f + c) * f + p1
}
