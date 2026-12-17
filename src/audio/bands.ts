// Waveform shapes split into bass, mids and highs, for the three-colour waveforms.

/** Loudness from 0 to 1 in each run of `samplesPerBucket` samples. */
export interface Bands {
  low: Float32Array
  mid: Float32Array
  high: Float32Array
  samplesPerBucket: number
}

const LOW_HZ = 200
const HIGH_HZ = 2500
/** Mids are quieter than bass on most records, so they are drawn a little bigger. */
const MID_BOOST = 1.15
const HIGH_BOOST = 1

export function computeBands(
  channels: Float32Array[],
  sampleRate: number,
  samplesPerBucket: number
): Bands {
  const length = channels[0]?.length ?? 0
  const buckets = Math.ceil(length / samplesPerBucket)
  const low = new Float32Array(buckets)
  const mid = new Float32Array(buckets)
  const high = new Float32Array(buckets)
  const kLow = 1 - Math.exp((-2 * Math.PI * LOW_HZ) / sampleRate)
  const kHigh = 1 - Math.exp((-2 * Math.PI * HIGH_HZ) / sampleRate)
  const left = channels[0]
  const right = channels[1] ?? left
  // Each band edge is two gentle filters in a row: l for the low edge, h for the high one.
  let l1 = 0
  let l2 = 0
  let l3 = 0
  let m1 = 0
  let h1 = 0
  let h2 = 0
  for (let b = 0; b < buckets; b++) {
    const end = Math.min(length, (b + 1) * samplesPerBucket)
    let lowTop = 0
    let midTop = 0
    let highTop = 0
    for (let i = b * samplesPerBucket; i < end; i++) {
      const v = (left[i] + right[i]) / 2
      l1 += (v - l1) * kLow
      l2 += (l1 - l2) * kLow
      const aboveLow = v - l1
      l3 += (aboveLow - l3) * kLow
      m1 += (aboveLow - l3 - m1) * kHigh
      h1 += (v - h1) * kHigh
      const aboveMid = v - h1
      h2 += (aboveMid - h2) * kHigh
      const m = Math.abs(m1)
      const h = Math.abs(aboveMid - h2)
      const l = Math.abs(l2)
      if (l > lowTop) lowTop = l
      if (m > midTop) midTop = m
      if (h > highTop) highTop = h
    }
    low[b] = Math.min(1, lowTop)
    mid[b] = Math.min(1, midTop * MID_BOOST)
    high[b] = Math.min(1, highTop * HIGH_BOOST)
  }
  return { low, mid, high, samplesPerBucket }
}

/** The same shape with fewer points. Each is between the average and the loudest of its stretch, so
 *  short bright hits do not hide the rest. */
export function shrinkBands(bands: Bands, points: number): Bands {
  const count = Math.min(points, bands.low.length)
  const shrink = (from: Float32Array): Float32Array => {
    const out = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      const end = Math.max(
        Math.floor((i * from.length) / count) + 1,
        Math.floor(((i + 1) * from.length) / count)
      )
      const start = Math.floor((i * from.length) / count)
      let top = 0
      let sum = 0
      for (let j = start; j < end; j++) {
        if (from[j] > top) top = from[j]
        sum += from[j]
      }
      out[i] = top * 0.35 + (sum / (end - start)) * 0.65
    }
    return out
  }
  return {
    low: shrink(bands.low),
    mid: shrink(bands.mid),
    high: shrink(bands.high),
    samplesPerBucket:
      count === 0 ? bands.samplesPerBucket : (bands.samplesPerBucket * bands.low.length) / count
  }
}
