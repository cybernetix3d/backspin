// Finds the musical key of a track: adds up how strongly each of the twelve notes
// sounds over the whole track, then sees which key's usual mix of notes fits best.

const RATE = 11025
const FFT_SIZE = 8192
/** Whole octaves, so that noise lands evenly on all twelve notes. */
const LOWEST_HZ = 63.6
const HIGHEST_HZ = LOWEST_HZ * 32
/** A peak has to stand this far above the sound around it to count as a note. */
const STAND_OUT = 2
const AROUND = 12
/** Tuning is measured in this many steps per semitone. */
const FINE = 10
/** Below this the notes are too evenly spread to call it a key, as with plain drums. */
const MIN_FIT = 0.55
const MIN_SECONDS = 8

/**
 * How much each note, from the root up, is usually heard in electronic music (after Faraldo's
 * "edma" profiles). Of the four sets tried, these did best on 150 loops with known keys.
 */
const MAJOR = [1.65, 0.47, 0.83, 0.67, 1.0, 0.93, 0.53, 1.32, 0.52, 0.74, 0.69, 0.64]
const MINOR = [1.72, 0.53, 0.76, 1.0, 0.56, 0.85, 0.5, 1.35, 0.75, 0.5, 0.92, 0.55]

/** 0 to 11 for C to B major, 12 to 23 for C to B minor, or null when there is no clear key. */
export function findKey(channels: Float32Array[], sampleRate: number): number | null {
  const audio = slowDown(channels, sampleRate)
  if (audio.length < RATE * MIN_SECONDS) return null
  const fine = noteStrengths(audio)
  const notes = foldToNotes(fine)
  let best = -1
  let fit = MIN_FIT
  for (let key = 0; key < 24; key++) {
    const c = similarity(notes, key >= 12 ? MINOR : MAJOR, key % 12)
    if (c > fit) {
      fit = c
      best = key
    }
  }
  return best < 0 ? null : best
}

/** Mono at about 11 kHz: plenty for the notes, and much quicker to work through. */
function slowDown(channels: Float32Array[], sampleRate: number): Float32Array {
  const length = channels[0]?.length ?? 0
  const step = sampleRate / RATE
  const out = new Float32Array(Math.floor(length / step))
  const k = 1 - Math.exp((-2 * Math.PI * 2500) / sampleRate)
  const state = [0, 0, 0]
  let next = 0
  let n = 0
  for (let i = 0; i < length && n < out.length; i++) {
    let v = 0
    for (const ch of channels) v += ch[i]
    v /= channels.length
    for (let s = 0; s < 3; s++) {
      state[s] += (v - state[s]) * k
      v = state[s]
    }
    if (i >= next) {
      out[n++] = v
      next += step
    }
  }
  return out
}

/** Strength of each tenth of a semitone, over all octaves. */
function noteStrengths(audio: Float32Array): Float64Array {
  const total = new Float64Array(12 * FINE)
  const window = Float64Array.from(
    { length: FFT_SIZE },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_SIZE)
  )
  const fft = new Fft(FFT_SIZE)
  const first = Math.ceil((LOWEST_HZ * FFT_SIZE) / RATE)
  const last = Math.floor((HIGHEST_HZ * FFT_SIZE) / RATE)
  const size = new Float64Array(last + AROUND + 1)
  const upTo = new Float64Array(last + AROUND + 2)
  const frame = new Float64Array(12 * FINE)
  for (let at = 0; at + FFT_SIZE <= audio.length; at += FFT_SIZE / 2) {
    for (let i = 0; i < FFT_SIZE; i++) {
      fft.re[i] = audio[at + i] * window[i]
      fft.im[i] = 0
    }
    fft.run()
    for (let b = 0; b < size.length; b++) {
      size[b] = Math.hypot(fft.re[b], fft.im[b])
      upTo[b + 1] = upTo[b] + size[b]
    }
    frame.fill(0)
    let sum = 0
    for (let b = first; b <= last; b++) {
      // Only the peaks: notes, not the noise of drums between them.
      if (size[b] <= size[b - 1] || size[b] < size[b + 1]) continue
      const near = (upTo[b + AROUND + 1] - upTo[b - AROUND]) / (2 * AROUND + 1)
      const clear = size[b] - near * STAND_OUT
      if (clear <= 0) continue
      const bend = size[b - 1] - 2 * size[b] + size[b + 1]
      const exact = b + (bend < 0 ? (0.5 * (size[b - 1] - size[b + 1])) / bend : 0)
      const midi = 69 + 12 * Math.log2((exact * RATE) / FFT_SIZE / 440)
      const slot = ((Math.round(midi * FINE) % (12 * FINE)) + 12 * FINE) % (12 * FINE)
      frame[slot] += clear
      sum += clear
    }
    // Every moment counts the same, whether it is loud or quiet.
    if (sum > 1e-6) for (let i = 0; i < frame.length; i++) total[i] += frame[i] / sum
  }
  return total
}

/** Twelve notes, allowing for a track that is tuned a little high or low. */
function foldToNotes(fine: Float64Array): Float64Array {
  let x = 0
  let y = 0
  fine.forEach((v, i) => {
    const turn = (2 * Math.PI * i) / FINE
    x += v * Math.cos(turn)
    y += v * Math.sin(turn)
  })
  const offset = (Math.atan2(y, x) / (2 * Math.PI)) * FINE
  const notes = new Float64Array(12)
  fine.forEach((v, i) => {
    const away = (i - offset) / FINE
    const note = Math.round(away)
    // Right on the note counts in full, halfway between two notes not at all.
    notes[((note % 12) + 12) % 12] += v * Math.max(0, 1 - 2 * Math.abs(away - note))
  })
  return notes
}

function similarity(notes: Float64Array, profile: number[], root: number): number {
  const mean = notes.reduce((s, v) => s + v, 0) / 12
  const pMean = profile.reduce((s, v) => s + v, 0) / 12
  let both = 0
  let a = 0
  let b = 0
  for (let i = 0; i < 12; i++) {
    const n = notes[(root + i) % 12] - mean
    const p = profile[i] - pMean
    both += n * p
    a += n * n
    b += p * p
  }
  return a > 0 ? both / Math.sqrt(a * b) : 0
}

/** A plain in-place fast Fourier transform. */
class Fft {
  readonly re: Float64Array
  readonly im: Float64Array
  private readonly cos: Float64Array
  private readonly sin: Float64Array
  private readonly swap: Uint32Array

  constructor(private readonly size: number) {
    this.re = new Float64Array(size)
    this.im = new Float64Array(size)
    this.cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size))
    this.sin = Float64Array.from(
      { length: size / 2 },
      (_, i) => -Math.sin((2 * Math.PI * i) / size)
    )
    this.swap = new Uint32Array(size)
    const bits = Math.log2(size)
    for (let i = 0; i < size; i++) {
      let r = 0
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b)
      this.swap[i] = r
    }
  }

  run(): void {
    const { re, im, cos, sin, swap, size } = this
    for (let i = 0; i < size; i++) {
      const j = swap[i]
      if (j <= i) continue
      const r = re[i]
      re[i] = re[j]
      re[j] = r
      const m = im[i]
      im[i] = im[j]
      im[j] = m
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (half * 2)
      for (let start = 0; start < size; start += half * 2) {
        for (let k = 0; k < half; k++) {
          const c = cos[k * step]
          const s = sin[k * step]
          const i = start + k
          const j = i + half
          const r = re[j] * c - im[j] * s
          const m = re[j] * s + im[j] * c
          re[j] = re[i] - r
          im[j] = im[i] - m
          re[i] += r
          im[i] += m
        }
      }
    }
  }
}
