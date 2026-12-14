import { expect, test } from 'vitest'
import { decodeTrack, MAX_TRACK_SECONDS } from '../../src/audio/decode'

function fakeBuffer(seconds: number, channels = 2, sampleRate = 100): AudioBuffer {
  const length = Math.round(seconds * sampleRate)
  return {
    duration: seconds,
    length,
    sampleRate,
    numberOfChannels: channels,
    // Lazily made, so a refused long track never allocates.
    getChannelData: () => new Float32Array(length)
  } as unknown as AudioBuffer
}
function ctx(result: AudioBuffer | Error): BaseAudioContext {
  return {
    decodeAudioData: () => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result))
  } as unknown as BaseAudioContext
}

test('the limit is 30 minutes', () => {
  expect(MAX_TRACK_SECONDS).toBe(1800)
})

test('a file that cannot be decoded is unreadable', async () => {
  expect(await decodeTrack(ctx(new Error('bad data')), new ArrayBuffer(8))).toEqual({ ok: false, reason: 'unreadable' })
})

test('an empty file is unreadable', async () => {
  expect(await decodeTrack(ctx(fakeBuffer(0)), new ArrayBuffer(0))).toEqual({ ok: false, reason: 'unreadable' })
})

test('a track over 30 minutes is refused', async () => {
  expect(await decodeTrack(ctx(fakeBuffer(1801)), new ArrayBuffer(8))).toEqual({ ok: false, reason: 'too-long' })
})

test('a track of exactly 30 minutes loads', async () => {
  const r = await decodeTrack(ctx(fakeBuffer(1800)), new ArrayBuffer(8))
  expect(r.ok).toBe(true)
  if (r.ok) {
    expect(r.channels).toHaveLength(2)
    expect(r.sampleRate).toBe(100)
    expect(r.durationSec).toBe(1800)
  }
})

test('surround files keep only the first two channels', async () => {
  const r = await decodeTrack(ctx(fakeBuffer(1, 6)), new ArrayBuffer(8))
  expect(r.ok && r.channels.length).toBe(2)
})

// ---- the cheap check before decoding ----
import { isClearlyTooLong } from '../../src/audio/decode'

function wavHeader(byteRate: number, totalBytes: number): ArrayBuffer {
  const b = new ArrayBuffer(totalBytes)
  const v = new DataView(b)
  ;[...'RIFF'].forEach((c, i) => v.setUint8(i, c.charCodeAt(0)))
  ;[...'WAVEfmt '].forEach((c, i) => v.setUint8(8 + i, c.charCodeAt(0)))
  v.setUint32(28, byteRate, true)
  return b
}
function flacHeader(rate: number, totalSamples: number): ArrayBuffer {
  const b = new ArrayBuffer(64)
  const v = new DataView(b)
  ;[...'fLaC'].forEach((c, i) => v.setUint8(i, c.charCodeAt(0)))
  v.setUint8(18, rate >> 12)
  v.setUint8(19, (rate >> 4) & 0xff)
  v.setUint8(20, (rate & 0x0f) << 4)
  v.setUint8(21, Math.floor(totalSamples / 2 ** 32) & 0x0f)
  v.setUint32(22, totalSamples % 2 ** 32, false)
  return b
}

test('a long WAV is spotted from its header', () => {
  // 100 bytes a second: 200 000 bytes is over 33 minutes, 170 000 is under 30.
  expect(isClearlyTooLong(wavHeader(100, 200_000))).toBe(true)
  expect(isClearlyTooLong(wavHeader(100, 170_000))).toBe(false)
})

test('a long FLAC is spotted from its header', () => {
  expect(isClearlyTooLong(flacHeader(44100, 44100 * 7200))).toBe(true)
  expect(isClearlyTooLong(flacHeader(44100, 44100 * 360))).toBe(false)
  expect(isClearlyTooLong(flacHeader(96000, 96000 * 60 * 60 * 20))).toBe(true) // needs the top 4 bits
})

test('small and unrecognised files are left to the decoder', () => {
  expect(isClearlyTooLong(new ArrayBuffer(0))).toBe(false)
  expect(isClearlyTooLong(new ArrayBuffer(5000))).toBe(false)
})

test('a long file is refused without decoding it', async () => {
  let decoded = false
  const c = { decodeAudioData: () => ((decoded = true), Promise.reject(new Error('x'))) } as unknown as BaseAudioContext
  expect(await decodeTrack(c, wavHeader(100, 200_000))).toEqual({ ok: false, reason: 'too-long' })
  expect(decoded).toBe(false)
})
