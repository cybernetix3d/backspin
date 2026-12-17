// How loud a track is, for auto gain. A gated loudness in the spirit of EBU R128 / LUFS:
// the track is read in 400 ms blocks, near-silence and the quiet parts (more than 10 dB
// under the average) are left out, so an intro or breakdown does not make a track seem
// quiet. It is not K-weighted, so it reads a little higher than a LUFS meter on bassy
// music; that does not matter here, as every track is measured the same way.

/** Loudness tracks are brought to, in dB of the gated block level. */
export const AUTO_GAIN_TARGET_DB = -11
/** Auto gain never turns a track up or down more than this. */
export const AUTO_GAIN_MAX_DB = 9

const BLOCK_SEC = 0.4
const ABSOLUTE_GATE_DB = -70
const RELATIVE_GATE_DB = -10

const toDb = (meanSquare: number): number => 10 * Math.log10(meanSquare)

/** The track's gated loudness in dB, or null for silence. */
export function loudnessDb(channels: readonly Float32Array[], sampleRate: number): number | null {
  const length = channels[0]?.length ?? 0
  const block = Math.max(1, Math.round(BLOCK_SEC * sampleRate))
  const blocks: number[] = []
  for (let start = 0; start + block <= length; start += block) {
    let sum = 0
    for (const ch of channels) {
      for (let i = start; i < start + block; i++) sum += ch[i] * ch[i]
    }
    blocks.push(sum / (block * channels.length))
  }
  const loud = blocks.filter((ms) => ms > 0 && toDb(ms) > ABSOLUTE_GATE_DB)
  if (loud.length === 0) return null
  const average = loud.reduce((a, b) => a + b, 0) / loud.length
  const kept = loud.filter((ms) => toDb(ms) > toDb(average) + RELATIVE_GATE_DB)
  return toDb(kept.reduce((a, b) => a + b, 0) / kept.length)
}

/** The level that brings a track of this loudness to the target, within the limits. */
export function autoGainFor(loudness: number | null): number {
  if (loudness === null) return 1
  const db = Math.min(AUTO_GAIN_MAX_DB, Math.max(-AUTO_GAIN_MAX_DB, AUTO_GAIN_TARGET_DB - loudness))
  return 10 ** (db / 20)
}
