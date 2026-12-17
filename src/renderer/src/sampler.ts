// The sampler's 8 slots: which sound is in each, kept between sessions. A slot is filled by
// dropping a library track on a SAMPLER pad; the sound itself lives in the audio engine.
import { decodeTrack } from '../../audio/decode'
import type { Engine } from '../../audio/engine'

const SAMPLER_KEY = 'sampler'
/** Samples are short sounds: only the start of a longer file is kept. */
export const SAMPLE_SECONDS = 30
export const SLOTS = 8

interface Saved {
  path: string
  name: string
}

export class SamplerSlots {
  /** Each slot's name, or null when it is empty. */
  slots: (string | null)[] = Array<string | null>(SLOTS).fill(null)
  /** Which slots are sounding, as the engine last said. */
  playing: boolean[] = Array<boolean>(SLOTS).fill(false)
  /** Goes up whenever a slot changes, so the pads know to redraw. */
  version = 0
  private saved: (Saved | null)[] = Array<Saved | null>(SLOTS).fill(null)
  private readonly token = Array<number>(SLOTS).fill(0)

  constructor(private readonly engine: Engine) {
    // An engine without a sampler (an older build) simply never reports one playing.
    const reports = engine as Engine & {
      onSampler?: (cb: (s: { playing: boolean[] }) => void) => () => void
    }
    reports.onSampler?.((s) => {
      this.playing = s.playing.slice()
      this.version++
    })
    try {
      const list = JSON.parse(localStorage.getItem(SAMPLER_KEY) ?? '[]') as unknown
      if (Array.isArray(list)) {
        list.slice(0, SLOTS).forEach((s: unknown, slot) => {
          const one = s as Partial<Saved> | null
          if (typeof one?.path === 'string' && typeof one.name === 'string') {
            void this.load(slot, one.path, one.name)
          }
        })
      }
    } catch {
      // A damaged saved list just means empty slots.
    }
  }

  /** Puts a file into a slot. Resolves false if the file could not be read. */
  async load(slot: number, path: string, name: string): Promise<boolean> {
    if (slot < 0 || slot >= SLOTS) return false
    const token = ++this.token[slot]
    let bytes: ArrayBuffer
    try {
      bytes = await window.api.readFile(path)
    } catch {
      return false
    }
    const rate = this.engine.output?.sampleRate ?? 48000
    const decoded = await decodeTrack(new OfflineAudioContext(2, 1, rate), bytes)
    if (!decoded.ok || token !== this.token[slot]) return false
    const keep = Math.min(decoded.channels[0].length, SAMPLE_SECONDS * decoded.sampleRate)
    this.engine.send({
      type: 'sampleLoad',
      slot,
      channels: decoded.channels.map((c) => c.slice(0, keep)),
      sampleRate: decoded.sampleRate
    })
    this.slots[slot] = name
    this.saved[slot] = { path, name }
    this.changed()
    return true
  }

  clear(slot: number): void {
    this.token[slot]++
    this.engine.send({ type: 'sampleClear', slot })
    this.slots[slot] = null
    this.saved[slot] = null
    this.changed()
  }

  private changed(): void {
    this.version++
    localStorage.setItem(SAMPLER_KEY, JSON.stringify(this.saved))
  }
}
