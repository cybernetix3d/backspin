// Writes a set to disk while it is being played. The file is complete and
// playable after every piece, so a crash or power cut loses under a second.
import { closeSync, mkdirSync, openSync, statfsSync, writeSync } from 'fs'
import { join } from 'path'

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
  private rate = 0
  private seconds = 0
  private base = ''
  private part = 1
  /** The latest recording's file. */
  path: string | null = null

  constructor(
    private readonly folder: string,
    private readonly maxDataBytes = MAX_DATA_BYTES
  ) {}

  get active(): boolean {
    return this.file !== null
  }

  start(now = new Date()): StartResult {
    this.stop()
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

  /** Adds interleaved stereo. Returns the length safely written so far, in seconds. Throws if the disk refuses. */
  append(samples: Float32Array, sampleRate: number): number {
    let file = this.file
    if (file === null) return this.seconds
    const bytes = samples.length * BYTES_PER_SAMPLE
    const full = this.dataBytes + bytes > this.maxDataBytes
    if (this.dataBytes > 0 && (full || sampleRate !== this.rate)) {
      this.stop()
      file = this.open(`${this.base} part ${++this.part}`)
    }
    this.rate = sampleRate
    writeAll(file, to24Bit(samples), HEADER_BYTES + this.dataBytes)
    this.dataBytes += bytes
    writeAll(file, header(this.dataBytes, sampleRate), 0)
    this.seconds += samples.length / CHANNELS / sampleRate
    return this.seconds
  }

  stop(): void {
    if (this.file === null) return
    closeSync(this.file)
    this.file = null
  }

  /** Never writes over an earlier recording. */
  private open(name: string): number {
    for (let n = 1; ; n++) {
      const path = join(this.folder, n === 1 ? `${name}.wav` : `${name} (${n}).wav`)
      try {
        const file = openSync(path, 'wx')
        this.file = file
        this.path = path
        this.dataBytes = 0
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
