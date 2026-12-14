export interface Peaks {
  min: Float32Array
  max: Float32Array
  samplesPerBucket: number
}

/** Lowest and highest sample in each run of `samplesPerBucket` samples, across all channels. */
export function computePeaks(channels: Float32Array[], samplesPerBucket: number): Peaks {
  const length = channels.length === 0 ? 0 : channels[0].length
  const buckets = Math.ceil(length / samplesPerBucket)
  const min = new Float32Array(buckets)
  const max = new Float32Array(buckets)
  for (let b = 0; b < buckets; b++) {
    const start = b * samplesPerBucket
    const end = Math.min(length, start + samplesPerBucket)
    let lo = Infinity
    let hi = -Infinity
    for (const ch of channels) {
      for (let i = start; i < end; i++) {
        const v = ch[i]
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
    }
    min[b] = lo
    max[b] = hi
  }
  return { min, max, samplesPerBucket }
}
