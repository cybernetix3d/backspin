// Writes a set to disk while it is being played, as WAV or MP3. The file is complete
// and playable after every piece, so a crash or power cut loses under a second.
import { Mp3Encoder } from '@breezystack/lamejs'
import { closeSync, mkdirSync, openSync, statfsSync, writeSync } from 'fs'
import { join } from 'path'

/** WAV: 24-bit, as played. MP3: 320 kbps, about 144 MB an hour, to share. */
export type RecordFormat = 'wav' | 'mp3'
export const RECORD_FORMATS: readonly RecordFormat[] = ['wav', 'mp3']
const MP3_KBPS = 320
/** The rates MP3 can hold. Faster sound cards are halved to fit. */
const MP3_RATES = [32000, 44100, 48000]
/**
 * MP3 is encoded this many samples at a time (two of its frames, about 50 ms of sound, 2 ms of
 * work), with a break between, so the main process never stops for long. Sound plays in the
 * window's audio thread, so this cannot cause dropouts either way.
 */
const MP3_SLICE = 1152 * 2

const HEADER_BYTES = 44
const CHANNELS = 2
const BYTES_PER_SAMPLE = 3
/** WAV files cannot pass 4 GB. At about 4 hours a second file carries on from the first. */
const MAX_DATA_BYTES = 4_000_000_000
/** Room for roughly an hour. */
const MIN_FREE_BYTES = 1_000_000_000

export type StartResult = 'ok' | 'disk-full' | 'cannot-write'

export class Recording {
  private file: number | null = null
  private dataBytes = 0
  /** Sound has gone into the current file. */
  private begun = false
  private rate = 0
  private seconds = 0
  private base = ''
  private part = 1
  private format: RecordFormat = 'wav'
  private mp3: Mp3Encoder | null = null
  /** MP3 only: how many sound card samples make one in the file. */
  private squeeze = 1
  /** MP3 only: sound waiting to be encoded, oldest first. */
  private queue: { left: Int16Array; right: Int16Array; at: number }[] = []
  private pumping = false
  private failed: unknown = null
  private waiting: (() => void)[] = []
  /** The latest recording's file. */
  path: string | null = null

  constructor(
    private readonly folder: string,
    private readonly maxDataBytes = MAX_DATA_BYTES
  ) {}

  get active(): boolean {
    return this.file !== null
  }

  start(format: RecordFormat = 'wav', now = new Date()): StartResult {
    this.stop()
    this.format = format
    this.failed = null
    try {
      mkdirSync(this.folder, { recursive: true })
      const disk = statfsSync(this.folder)
      if (disk.bavail * disk.bsize < MIN_FREE_BYTES) return 'disk-full'
      const two = (n: number): string => String(n).padStart(2, '0')
      const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
      this.base = `Backspin ${day} at ${two(now.getHours())}.${two(now.getMinutes())}`
      this.part = 1
      this.seconds = 0
      this.rate = 0
      this.open(this.base)
      return 'ok'
    } catch {
      this.stop()
      return 'cannot-write'
    }
  }

  /**
   * Adds interleaved stereo. Returns the length safely written so far, in seconds (for MP3,
   * handed over: it reaches the disk within moments). Throws if the disk refuses.
   */
  append(samples: Float32Array, sampleRate: number): number {
    if (this.failed !== null) throw this.failed
    let file = this.file
    if (file === null) return this.seconds
    const mp3 = this.format === 'mp3'
    const bytes = mp3 ? 0 : samples.length * BYTES_PER_SAMPLE
    const full = this.dataBytes + bytes > this.maxDataBytes
    if (this.begun && (full || sampleRate !== this.rate)) {
      this.stop()
      file = this.open(`${this.base} part ${++this.part}`)
    }
    this.rate = sampleRate
    this.begun = true
    if (mp3) {
      this.mp3 ??= this.encoder(sampleRate)
      this.queue.push({ ...to16Bit(samples, this.squeeze), at: 0 })
      if (!this.pumping) {
        this.pumping = true
        setImmediate(this.pump)
      }
    } else {
      writeAll(file, to24Bit(samples), HEADER_BYTES + this.dataBytes)
      this.dataBytes += bytes
      writeAll(file, header(this.dataBytes, sampleRate), 0)
    }
    this.seconds += samples.length / CHANNELS / sampleRate
    return this.seconds
  }

  stop(): void {
    if (this.file === null) return
    try {
      // What is still waiting, then the last part of a frame the encoder holds.
      while (this.queue.length > 0) this.encodeSlice()
      if (this.mp3 !== null) this.write(bytes(this.mp3.flush()))
    } finally {
      this.mp3 = null
      this.queue = []
      closeSync(this.file)
      this.file = null
      this.settle()
    }
  }

  /** Resolves once everything handed over so far is on disk. */
  written(): Promise<void> {
    if (!this.pumping) return Promise.resolve()
    return new Promise((resolve) => this.waiting.push(resolve))
  }

  private pump = (): void => {
    if (this.file === null || this.queue.length === 0) return this.settle()
    try {
      this.encodeSlice()
    } catch (err) {
      this.failed = err
      this.queue = []
      return this.settle()
    }
    setImmediate(this.pump)
  }

  private settle(): void {
    this.pumping = false
    for (const resolve of this.waiting.splice(0)) resolve()
  }

  private encodeSlice(): void {
    const next = this.queue[0]
    const end = Math.min(next.left.length, next.at + MP3_SLICE)
    const out = this.mp3!.encodeBuffer(
      next.left.subarray(next.at, end),
      next.right.subarray(next.at, end)
    )
    next.at = end
    if (end === next.left.length) this.queue.shift()
    this.write(bytes(out))
  }

  /** MP3 frames go on the end. */
  private write(data: Buffer): void {
    if (this.file === null || data.length === 0) return
    writeAll(this.file, data, this.dataBytes)
    this.dataBytes += data.length
  }

  private encoder(sampleRate: number): Mp3Encoder {
    this.squeeze = 1
    while (!MP3_RATES.includes(sampleRate / this.squeeze) && sampleRate / this.squeeze > 48000)
      this.squeeze *= 2
    const rate = sampleRate / this.squeeze
    if (!MP3_RATES.includes(rate)) throw new Error(`MP3 cannot hold ${sampleRate} Hz`)
    return new Mp3Encoder(CHANNELS, rate, MP3_KBPS)
  }

  /** Never writes over an earlier recording. */
  private open(name: string): number {
    for (let n = 1; ; n++) {
      const ext = `.${this.format}`
      const path = join(this.folder, n === 1 ? `${name}${ext}` : `${name} (${n})${ext}`)
      try {
        const file = openSync(path, 'wx')
        this.file = file
        this.path = path
        this.dataBytes = 0
        this.begun = false
        return file
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      }
    }
  }
}

function writeAll(file: number, data: Buffer, at: number): void {
  for (let done = 0; done < data.length;) {
    done += writeSync(file, data, done, data.length - done, at + done)
  }
}

/** The encoder hands back an Int8Array, whatever its types say. */
const bytes = (a: ArrayBufferView): Buffer => Buffer.from(a.buffer, a.byteOffset, a.byteLength)

/** Interleaved stereo in, 16-bit left and right out. `squeeze` samples are averaged into one. */
function to16Bit(samples: Float32Array, squeeze: number): { left: Int16Array; right: Int16Array } {
  const frames = Math.floor(samples.length / CHANNELS / squeeze)
  const left = new Int16Array(frames)
  const right = new Int16Array(frames)
  const to16 = (v: number): number => Math.round(Math.max(-1, Math.min(1, v)) * 32767)
  for (let f = 0; f < frames; f++) {
    let l = 0
    let r = 0
    for (let k = 0; k < squeeze; k++) {
      const i = (f * squeeze + k) * CHANNELS
      l += samples[i]
      r += samples[i + 1]
    }
    left[f] = to16(l / squeeze)
    right[f] = to16(r / squeeze)
  }
  return { left, right }
}

function to24Bit(samples: Float32Array): Buffer {
  const out = Buffer.allocUnsafe(samples.length * BYTES_PER_SAMPLE)
  for (let i = 0, o = 0; i < samples.length; i++, o += 3) {
    const v = Math.round(Math.max(-1, Math.min(1, samples[i])) * 8388607)
    out[o] = v & 0xff
    out[o + 1] = (v >> 8) & 0xff
    out[o + 2] = (v >> 16) & 0xff
  }
  return out
}

function header(dataBytes: number, sampleRate: number): Buffer {
  const h = Buffer.alloc(HEADER_BYTES)
  const frame = CHANNELS * BYTES_PER_SAMPLE
  h.write('RIFF', 0)
  h.writeUInt32LE(HEADER_BYTES - 8 + dataBytes, 4)
  h.write('WAVEfmt ', 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(CHANNELS, 22)
  h.writeUInt32LE(sampleRate, 24)
  h.writeUInt32LE(sampleRate * frame, 28)
  h.writeUInt16LE(frame, 32)
  h.writeUInt16LE(BYTES_PER_SAMPLE * 8, 34)
  h.write('data', 36)
  h.writeUInt32LE(dataBytes, 40)
  return h
}
