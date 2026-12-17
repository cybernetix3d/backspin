import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { parseFile } from 'music-metadata'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { EngineCore } from '../../src/audio/core/engine-core'
import { Recording } from '../../src/main/recording'

const SR = 44100
const at = new Date(2026, 11, 16, 21, 5)
let dir: string
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'rec-'))))
afterEach(() => rmSync(dir, { recursive: true }))

function readWav(path: string): { rate: number; frames: number; sample: (i: number) => number } {
  const b = readFileSync(path)
  expect(
    b.toString('latin1', 0, 4) + b.toString('latin1', 8, 16) + b.toString('latin1', 36, 40)
  ).toBe('RIFFWAVEfmt data')
  expect(b.readUInt32LE(4)).toBe(b.length - 8)
  expect(b.readUInt32LE(40)).toBe(b.length - 44)
  return {
    rate: b.readUInt32LE(24),
    frames: (b.length - 44) / 6,
    sample: (i) => b.readIntLE(44 + i * 3, 3) / 8388607
  }
}

test('the file holds exactly what came out of the master, with nothing lost', () => {
  const rec = new Recording(dir)
  const core = new EngineCore(SR)
  const track = Float32Array.from({ length: SR * 3 }, (_, i) => 0.5 * Math.sin(i / 20))
  core.apply({ type: 'load', deck: 0, channels: [track, track.map((v) => -v)], sampleRate: SR })
  core.apply({ type: 'play', deck: 0 })
  expect(rec.start('wav', at)).toBe('ok')
  let ended = 0
  core.onRecorded = (samples, rate, last) => {
    rec.append(samples, rate)
    if (last) ended++
  }
  const heard: number[] = []
  const block = new Float32Array(128 * 4)
  core.record(true)
  for (let i = 0; i < 700; i++) {
    core.renderInterleaved(block)
    for (let f = 0; f < 128; f++) heard.push(block[f * 4], block[f * 4 + 1])
  }
  core.record(false)
  core.renderInterleaved(block)
  rec.stop()
  expect(ended).toBe(1)
  expect(readdirSync(dir)).toEqual(['Backspin 2026-12-16 at 21.05.wav'])
  const wav = readWav(rec.path ?? '')
  expect([wav.rate, wav.frames]).toEqual([SR, 700 * 128])
  let worst = 0
  heard.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - wav.sample(i)))))
  expect(worst).toBeLessThan(1e-6)
})

test('is playable at every moment, so a crash keeps the set', () => {
  const rec = new Recording(dir)
  rec.start('wav', at)
  expect(rec.append(new Float32Array(SR * 2), SR)).toBeCloseTo(1)
  expect(readWav(rec.path ?? '').frames).toBe(SR)
  expect(rec.append(new Float32Array(SR), SR)).toBeCloseTo(1.5)
  expect(readWav(rec.path ?? '').frames).toBe(SR * 1.5)
  rec.stop()
})

test('never writes over an earlier recording', () => {
  const rec = new Recording(dir)
  for (let i = 0; i < 2; i++) {
    rec.start('wav', at)
    rec.append(new Float32Array(10), SR)
    rec.stop()
  }
  expect(readdirSync(dir)).toHaveLength(2)
})

test('carries on in a new file at the size limit or when the sound card changes rate', () => {
  const rec = new Recording(dir, 600)
  rec.start('wav', at)
  rec.append(new Float32Array(200), SR)
  rec.append(new Float32Array(100), SR)
  rec.append(new Float32Array(100), 48000)
  rec.stop()
  expect(
    readdirSync(dir)
      .sort()
      .map((f) => [f.slice(28), readWav(join(dir, f)).frames, readWav(join(dir, f)).rate])
  ).toEqual([
    [' part 2.wav', 50, SR],
    [' part 3.wav', 50, 48000],
    ['.wav', 100, SR]
  ])
})

test('says so when the folder cannot be made', () => {
  // A folder inside a file cannot be made on any system. (/dev/null/nope can, on Windows.)
  const file = join(dir, 'a-file')
  writeFileSync(file, '')
  expect(new Recording(join(file, 'nope')).start('wav', at)).toBe('cannot-write')
})

describe('MP3', () => {
  const tone = (seconds: number, rate = SR): Float32Array =>
    Float32Array.from({ length: rate * seconds * 2 }, (_, i) => 0.4 * Math.sin((i >> 1) / 15))

  test('a 320 kbps MP3 of the right length, playable before it is stopped', async () => {
    const rec = new Recording(dir)
    expect(rec.start('mp3', at)).toBe('ok')
    // Handing sound over is quick: the encoding happens in short slices afterwards.
    // Compared with the encoding itself, as test machines vary in speed.
    const handed = performance.now()
    for (let s = 0; s < 20; s++) rec.append(tone(1), SR)
    const encoding = performance.now()
    await rec.written()
    expect(encoding - handed).toBeLessThan((performance.now() - encoding) / 3)
    // Still recording: what is on disk already plays.
    const during = await parseFile(rec.path!)
    expect(during.format.codec).toMatch(/MPEG 1 Layer 3/)
    rec.stop()
    expect(readdirSync(dir)).toEqual(['Backspin 2026-12-16 at 21.05.mp3'])
    const after = await parseFile(join(dir, 'Backspin 2026-12-16 at 21.05.mp3'), { duration: true })
    expect(after.format.sampleRate).toBe(SR)
    expect(after.format.numberOfChannels).toBe(2)
    expect(after.format.bitrate).toBe(320000)
    expect(Math.abs((after.format.duration ?? 0) - 20)).toBeLessThan(0.1)
  })

  test('the encoder never holds the main process up for long', async () => {
    const rec = new Recording(dir)
    rec.start('mp3', at)
    rec.append(tone(1), SR)
    await rec.written() // the encoder warms up once, at the start
    for (let s = 0; s < 5; s++) rec.append(tone(1), SR)
    // Timers keep firing while the encoding goes on. Tests run it about twice as slow as the app.
    let gap = 0
    let last = performance.now()
    const tick = setInterval(() => {
      const now = performance.now()
      gap = Math.max(gap, now - last)
      last = now
    }, 1)
    await rec.written()
    clearInterval(tick)
    rec.stop()
    expect(gap).toBeLessThan(25)
  })

  test('a 96 kHz sound card is halved to fit', async () => {
    const rec = new Recording(dir)
    rec.start('mp3', at)
    for (let s = 0; s < 3; s++) rec.append(tone(1, 96000), 96000)
    rec.stop()
    const info = await parseFile(join(dir, readdirSync(dir)[0]), { duration: true })
    expect(info.format.sampleRate).toBe(48000)
    expect(Math.abs((info.format.duration ?? 0) - 3)).toBeLessThan(0.1)
  })
})
