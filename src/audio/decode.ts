/** The whole track is held in memory, so there is a limit (30 minutes in this version). */
export const MAX_TRACK_SECONDS = 1800

export type DecodeResult =
  | { ok: true; channels: Float32Array[]; sampleRate: number; durationSec: number }
  | { ok: false; reason: 'unreadable' | 'too-long' }

/** Compressed files (MP3, AAC) bigger than this cannot be under 30 minutes. */
const MAX_COMPRESSED_BYTES = 150 * 1024 * 1024

/**
 * Cheap look at the file before decoding, so a two-hour mix is refused without
 * first unpacking gigabytes of audio. Returns true only when sure.
 */
export function isClearlyTooLong(bytes: ArrayBuffer): boolean {
  const v = new DataView(bytes)
  const tag = (at: number): string =>
    bytes.byteLength >= at + 4
      ? String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3))
      : ''
  if (tag(0) === 'RIFF' && tag(8) === 'WAVE') {
    // Plain WAV: the header states bytes per second.
    if (tag(12) !== 'fmt ' || bytes.byteLength < 36) return false
    const byteRate = v.getUint32(28, true)
    return byteRate > 0 && bytes.byteLength / byteRate > MAX_TRACK_SECONDS + 5
  }
  if (tag(0) === 'fLaC') {
    // FLAC: the first block states the sample rate and total samples.
    if (bytes.byteLength < 26) return false
    const rate = (v.getUint8(18) << 12) | (v.getUint8(19) << 4) | (v.getUint8(20) >> 4)
    const total = (v.getUint8(21) & 0x0f) * 2 ** 32 + v.getUint32(22, false)
    return rate > 0 && total / rate > MAX_TRACK_SECONDS
  }
  return bytes.byteLength > MAX_COMPRESSED_BYTES
}

/** File bytes to raw audio. Never throws: a bad file is a result, not a crash. */
export async function decodeTrack(ctx: BaseAudioContext, bytes: ArrayBuffer): Promise<DecodeResult> {
  if (isClearlyTooLong(bytes)) return { ok: false, reason: 'too-long' }
  let buffer: AudioBuffer
  try {
    buffer = await ctx.decodeAudioData(bytes)
  } catch {
    return { ok: false, reason: 'unreadable' }
  }
  if (buffer.length === 0 || buffer.numberOfChannels === 0) return { ok: false, reason: 'unreadable' }
  if (buffer.duration > MAX_TRACK_SECONDS) return { ok: false, reason: 'too-long' }
  const channels: Float32Array[] = []
  for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) channels.push(buffer.getChannelData(c))
  return { ok: true, channels, sampleRate: buffer.sampleRate, durationSec: buffer.duration }
}
