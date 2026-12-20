// A dropped file keeps its path. An edited cut keeps its own copy of the audio.
import { decodeTrack } from '../../audio/decode'
import type { Engine } from '../../audio/engine'
import { deleteAudio, readAudio, storeAudio } from './sampleAudio'

const SAMPLER_KEY = 'sampler'
/** Samples are short sounds: only the start of a longer file is kept. */
export const SAMPLE_SECONDS = 30
export const SLOTS = 8

export interface SampleClip {
  name: string
  channels: Float32Array[]
  sampleRate: number
}

type Saved = { name: string; path: string } | { name: string; clipId: number }

const validSlot = (slot: number): boolean => Number.isInteger(slot) && slot >= 0 && slot < SLOTS

function playable(clip: SampleClip): boolean {
  const { sampleRate, channels } = clip
  return (
    Number.isFinite(sampleRate) &&
    sampleRate > 0 &&
    Array.isArray(channels) &&
    (channels.length === 1 || channels.length === 2) &&
    channels[0]?.length > 0 &&
    channels[0].length <= SAMPLE_SECONDS * sampleRate &&
    channels.every((c) => c instanceof Float32Array && c.length === channels[0].length)
  )
}

function discard(id: number): void {
  void deleteAudio(id).catch(() => console.warn('Could not remove unused sampler audio'))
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

  constructor(private readonly engine: Pick<Engine, 'send' | 'onSampler' | 'output'>) {
    engine.onSampler((s) => {
      this.playing = s.playing.slice()
      this.version++
    })
    try {
      const list = JSON.parse(localStorage.getItem(SAMPLER_KEY) ?? '[]') as unknown
      if (Array.isArray(list)) {
        list.slice(0, SLOTS).forEach((s: unknown, slot) => {
          const one = s as Saved | null
          if (typeof one?.name !== 'string') return
          if ('path' in one ? typeof one.path !== 'string' : !Number.isSafeInteger(one.clipId))
            return
          // Keep all assignments before any read finishes. Startup never rewrites the bank.
          this.saved[slot] = one
          void this.readClip(slot)
            .then((clip) => {
              if (clip && this.saved[slot] === one) this.publish(slot, clip)
            })
            .catch(() => console.warn('Could not restore sampler pad', slot + 1))
        })
      }
    } catch {
      // A damaged saved list just means empty slots.
    }
  }

  private async fromFile(path: string, name: string): Promise<SampleClip | null> {
    const bytes = await window.api.readFile(path)
    const rate = this.engine.output?.sampleRate ?? 48000
    const decoded = await decodeTrack(new OfflineAudioContext(2, 1, rate), bytes)
    if (!decoded.ok) return null
    const keep = Math.min(decoded.channels[0].length, SAMPLE_SECONDS * decoded.sampleRate)
    return {
      name,
      channels: decoded.channels.map((c) => c.slice(0, keep)),
      sampleRate: decoded.sampleRate
    }
  }

  /** Fresh buffers for preview/editing. The engine already owns the originals. */
  async readClip(slot: number): Promise<SampleClip | null> {
    const saved = this.saved[slot]
    if (!saved) return null
    try {
      const clip =
        'path' in saved
          ? await this.fromFile(saved.path, saved.name)
          : await readAudio(saved.clipId)
      return clip && playable(clip) && this.saved[slot] === saved ? clip : null
    } catch {
      return null
    }
  }

  /** Puts a file into a slot. Resolves false if the file could not be read or saved. */
  async load(slot: number, path: string, name: string): Promise<boolean> {
    if (!validSlot(slot)) return false
    const token = ++this.token[slot]
    try {
      const clip = await this.fromFile(path, name)
      if (!clip || token !== this.token[slot]) return false
      this.replace(slot, { path, name }, clip)
      return true
    } catch {
      return false
    }
  }

  async saveClip(slot: number, clip: SampleClip): Promise<void> {
    if (!validSlot(slot)) throw new Error('Choose a sampler pad from 1 to 8.')
    if (!playable(clip)) throw new Error(`Choose up to ${SAMPLE_SECONDS} seconds of audio.`)
    const token = ++this.token[slot]
    const name = clip.name.trim() || `Sample ${slot + 1}`
    // Copy just the cut, even if the editor passed subarrays into the full track.
    const copy = {
      name,
      channels: clip.channels.map((c) => c.slice()),
      sampleRate: clip.sampleRate
    }
    const clipId = await storeAudio(copy)
    try {
      if (token !== this.token[slot]) throw new Error('The pad changed during the save.')
      this.replace(slot, { name, clipId }, copy)
    } catch (error) {
      discard(clipId)
      throw error
    }
  }

  clear(slot: number): boolean {
    if (!validSlot(slot)) return false
    this.token[slot]++
    try {
      this.replace(slot, null, null)
      return true
    } catch {
      return false
    }
  }

  private replace(slot: number, entry: Saved | null, clip: SampleClip | null): void {
    const previous = this.saved[slot]
    const next = this.saved.slice()
    next[slot] = entry
    localStorage.setItem(SAMPLER_KEY, JSON.stringify(next))
    try {
      this.publish(slot, clip)
    } catch (error) {
      localStorage.setItem(SAMPLER_KEY, JSON.stringify(this.saved))
      throw error
    }
    this.saved = next
    if (previous && 'clipId' in previous) discard(previous.clipId)
  }

  private publish(slot: number, clip: SampleClip | null): void {
    if (clip) {
      const { channels, sampleRate } = clip
      this.engine.send({ type: 'sampleLoad', slot, channels, sampleRate })
    } else this.engine.send({ type: 'sampleClear', slot })
    this.slots[slot] = clip?.name ?? null
    this.version++
  }
}
