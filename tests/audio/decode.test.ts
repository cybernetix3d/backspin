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
