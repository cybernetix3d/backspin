/** The whole track is held in memory, so there is a limit (30 minutes in this version). */
export const MAX_TRACK_SECONDS = 1800

export type DecodeResult =
  | { ok: true; channels: Float32Array[]; sampleRate: number; durationSec: number }
  | { ok: false; reason: 'unreadable' | 'too-long' }

/** File bytes to raw audio. Never throws: a bad file is a result, not a crash. */
export async function decodeTrack(ctx: BaseAudioContext, bytes: ArrayBuffer): Promise<DecodeResult> {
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
