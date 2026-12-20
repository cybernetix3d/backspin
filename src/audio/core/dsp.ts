// Sound-shaping pieces for the mixer. Nothing here allocates while running.

const Q_FLAT = Math.SQRT1_2
/** Below this a filter's memory is inaudible; zeroing it keeps silence cheap to compute. */
const TINY = 1e-18
const FILTER_STEP = 32
const FILTER_Q = 1

type Shape = 'low' | 'high' | 'all'

/** Standard two-pole filter, one channel. */
class Biquad {
  private b0 = 1
  private b1 = 0
  private b2 = 0
  private a1 = 0
  private a2 = 0
  private z1 = 0
  private z2 = 0

  set(shape: Shape, hz: number, sampleRate: number): void {
    const w = (2 * Math.PI * hz) / sampleRate
    const c = Math.cos(w)
    const alpha = Math.sin(w) / (2 * Q_FLAT)
    const a0 = 1 + alpha
    this.a1 = (-2 * c) / a0
    this.a2 = (1 - alpha) / a0
    if (shape === 'all') {
      this.b0 = this.a2
      this.b1 = this.a1
      this.b2 = 1
    } else {
      const k = shape === 'low' ? 1 - c : 1 + c
      this.b0 = this.b2 = k / 2 / a0
      this.b1 = (shape === 'low' ? k : -k) / a0
    }
  }

  run(input: Float32Array, output: Float32Array): void {
    const { b0, b1, b2, a1, a2 } = this
    let z1 = this.z1
    let z2 = this.z2
    for (let i = 0; i < input.length; i++) {
      const x = input[i]
      const y = b0 * x + z1
      z1 = b1 * x - a1 * y + z2
      z2 = b2 * x - a2 * y
      output[i] = y
    }
    this.z1 = Math.abs(z1) < TINY ? 0 : z1
    this.z2 = Math.abs(z2) < TINY ? 0 : z2
  }
}

const LOW_MID_HZ = 250
const MID_HIGH_HZ = 2500

/**
 * Splits one channel into low, mid and high. The three add back up to the
 * original level at every frequency, so a centred EQ does not colour the sound.
 */
export class BandSplitter {
  private readonly lowPass = [new Biquad(), new Biquad()]
  private readonly highPass = [new Biquad(), new Biquad()]
  private readonly midPass = [new Biquad(), new Biquad()]
  private readonly topPass = [new Biquad(), new Biquad()]
  /** Gives the low band the same phase shift the other two get from the second split. */
  private readonly align = new Biquad()

  constructor(sampleRate: number) {
    this.setRate(sampleRate)
  }

  setRate(sampleRate: number): void {
    for (const f of this.lowPass) f.set('low', LOW_MID_HZ, sampleRate)
    for (const f of this.highPass) f.set('high', LOW_MID_HZ, sampleRate)
    for (const f of this.midPass) f.set('low', MID_HIGH_HZ, sampleRate)
    for (const f of this.topPass) f.set('high', MID_HIGH_HZ, sampleRate)
    this.align.set('all', MID_HIGH_HZ, sampleRate)
  }

  run(input: Float32Array, low: Float32Array, mid: Float32Array, high: Float32Array): void {
    this.lowPass[0].run(input, low)
    this.lowPass[1].run(low, low)
    this.align.run(low, low)
    this.highPass[0].run(input, high)
    this.highPass[1].run(high, high)
    this.midPass[0].run(high, mid)
    this.midPass[1].run(mid, mid)
    this.topPass[0].run(high, high)
    this.topPass[1].run(high, high)
  }
}

/** The filter knob: -1 low-pass closed, 0 off, 1 high-pass closed. Stereo, in place. */
export class SweepFilter {
  private readonly mem = new Float64Array(4)
  private at = 0
  private glide = 0

  constructor(private sampleRate: number) {
    this.setRate(sampleRate)
  }

  setRate(sampleRate: number): void {
    this.sampleRate = sampleRate
    this.glide = 1 - Math.exp(-FILTER_STEP / (sampleRate * 0.008))
  }

  run(l: Float32Array, r: Float32Array, target: number): void {
    const mem = this.mem
    for (let start = 0; start < l.length; start += FILTER_STEP) {
      const from = this.at
      this.at += (target - from) * this.glide
      if (Math.abs(this.at - target) < 1e-4) this.at = target
      if (from === 0 && this.at === 0) {
        mem.fill(0)
        continue
      }
      const end = Math.min(l.length, start + FILTER_STEP)
      const turn = Math.abs(this.at)
      const highPass = this.at > 0
      const hz = highPass ? 20 * 500 ** turn : 18000 * (60 / 18000) ** turn
      const g = Math.tan((Math.PI * Math.min(hz, this.sampleRate * 0.45)) / this.sampleRate)
      const k = 1 / FILTER_Q
      const a = 1 / (1 + g * (g + k))
      // Fade the filter in over the first part of the turn, so leaving the centre is seamless.
      const wet0 = Math.min(1, Math.abs(from) * 20)
      const wet1 = Math.min(1, turn * 20)
      for (let c = 0; c < 2; c++) {
        const buf = c === 0 ? l : r
        let s1 = mem[c * 2]
        let s2 = mem[c * 2 + 1]
        for (let i = start; i < end; i++) {
          const x = buf[i]
          const band = a * (s1 + g * (x - s2))
          const low = s2 + g * band
          s1 = 2 * band - s1
          s2 = 2 * low - s2
          const y = highPass ? x - k * band - low : low
          const wet = wet0 + ((wet1 - wet0) * (i - start)) / (end - start)
          buf[i] = x + (y - x) * wet
        }
        mem[c * 2] = Math.abs(s1) < TINY ? 0 : s1
        mem[c * 2 + 1] = Math.abs(s2) < TINY ? 0 : s2
      }
    }
  }
}

export const CEILING = 0.98

/** Holds peaks under full level with no added delay. Leaves quieter sound untouched. */
export class Limiter {
  private gain = 1
  private release = 0

  constructor(sampleRate: number) {
    this.setRate(sampleRate)
  }

  setRate(sampleRate: number): void {
    this.release = 1 - Math.exp(-1 / (sampleRate * 0.15))
  }

  run(l: Float32Array, r: Float32Array): void {
    let gain = this.gain
    for (let i = 0; i < l.length; i++) {
      const peak = Math.max(Math.abs(l[i]), Math.abs(r[i]))
      gain += (1 - gain) * this.release
      if (gain > 0.999999) gain = 1
      if (peak * gain > CEILING) gain = CEILING / peak
      l[i] *= gain
      r[i] *= gain
    }
    this.gain = gain
  }
}
