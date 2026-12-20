import type { EngineCommand, EngineState } from '../../shared/types'
import { MasterTap } from './master-tap'
import { Mixer } from './mix'
import { EditorPreview } from './preview'
import { Sampler } from './sampler'
import { DeckTransport } from './transport'

export const BLOCK_FRAMES = 128
export const OUT_CHANNELS = 4
/** A quantised sampler start this close to its beat plays at once instead. */
const SAMPLE_SNAP_SEC = 0.03

/**
 * The whole sound engine with no ties to any sound card or thread:
 * two decks and the sampler, commands in, audio blocks and state out.
 * Hosted by the native output worker on Windows and by an audio worklet elsewhere.
 */
export class EngineCore {
  readonly decks: [DeckTransport, DeckTransport]
  private readonly mixer: Mixer
  private readonly sampler: Sampler
  private readonly preview: EditorPreview
  private readonly planar: Float32Array[]
  private tap: MasterTap | null = null
  private rate: number
  /** Receives the master mix while recording. Set by whatever hosts the engine. */
  onRecorded: (samples: Float32Array, sampleRate: number, last: boolean) => void = () => {}
  /** Receives which sampler slots are loaded and playing, whenever that changes. */
  onSampler: (loaded: boolean[], playing: boolean[]) => void = () => {}

  constructor(outputSampleRate: number) {
    this.rate = outputSampleRate
    this.decks = [new DeckTransport(outputSampleRate), new DeckTransport(outputSampleRate)]
    this.mixer = new Mixer(outputSampleRate)
    this.sampler = new Sampler(outputSampleRate)
    this.preview = new EditorPreview(outputSampleRate)
    this.planar = []
    for (let c = 0; c < OUT_CHANNELS; c++) this.planar.push(new Float32Array(BLOCK_FRAMES))
  }

  /** Called when the sound card changes; playback carries on from the same spot. */
  setOutputRate(rate: number): void {
    if (this.tap !== null && rate !== this.rate) {
      // What was played at the old rate goes out marked as such.
      this.onRecorded(this.tap.rest(), this.rate, false)
      this.tap = this.newTap()
    }
    this.rate = rate
    this.decks[0].setOutputRate(rate)
    this.decks[1].setOutputRate(rate)
    this.mixer.setRate(rate)
    this.sampler.setRate(rate)
    this.preview.setRate(rate)
  }

  /** Returns false only when a load was refused. Malformed commands are ignored. */
  apply(cmd: EngineCommand): boolean {
    if (cmd === null || typeof cmd !== 'object') return true
    if (cmd.type === 'mixer') {
      this.mixer.set(cmd.positions)
      return true
    }
    if (cmd.type === 'preview' || cmd.type === 'previewStop') {
      this.preview.play(cmd.type === 'preview' ? cmd : null)
      return true
    }
    if (!('deck' in cmd)) {
      this.applySampler(cmd)
      this.flushSampler()
      return true
    }
    const deck = this.decks[cmd.deck]
    if (deck === undefined) return true
    if (cmd.type === 'fx') {
      this.mixer.setFx(cmd.deck, cmd.fx)
      return true
    }
    if (cmd.type === 'build') {
      this.mixer.startBuild(cmd.deck, cmd)
      return true
    }
    if (cmd.type === 'buildOff') {
      this.mixer.stopBuild(cmd.deck, cmd.soft)
      return true
    }
    if (cmd.type === 'autoGain') {
      this.mixer.setAutoGain(cmd.deck, cmd.gain)
      return true
    }
    if (cmd.type === 'load') return deck.load(cmd.channels, cmd.sampleRate, cmd.autoplay)
    deck.apply(cmd)
    return true
  }

  private applySampler(cmd: EngineCommand): void {
    const s = this.sampler
    switch (cmd.type) {
      case 'sampleLoad':
        s.load(cmd.slot, cmd.channels, cmd.sampleRate)
        return
      case 'sampleClear':
        s.clear(cmd.slot)
        return
      case 'samplePlay':
        s.play(cmd.slot, cmd.grid === undefined ? 0 : this.framesToBeat(cmd.grid))
        return
      case 'sampleStop':
        s.stop(cmd.slot)
        return
      case 'samplerVolume':
        s.setVolume(cmd.level)
        return
    }
  }

  /**
   * Output frames until the deck's next beat, or 0 to play at once: when the deck is not
   * moving, or the pad hit is less than SAMPLE_SNAP_SEC early or late.
   */
  private framesToBeat(grid: { deck: number; firstBeatSec: number; beatSec: number }): number {
    const deck = this.decks[grid.deck as 0 | 1]
    const tempo = deck?.tempo ?? 0
    if (!(tempo > 0) || !(grid.beatSec > 0) || !Number.isFinite(grid.firstBeatSec)) return 0
    const pos = deck.positionSec
    const beat = Math.ceil((pos - grid.firstBeatSec) / grid.beatSec)
    const away = (grid.firstBeatSec + beat * grid.beatSec - pos) / tempo
    const since = grid.beatSec / tempo - away
    return Math.min(away, since) < SAMPLE_SNAP_SEC ? 0 : Math.round(away * this.rate)
  }

  /** Tells the host about the sampler if anything changed. */
  private flushSampler(): void {
    if (!this.sampler.changed) return
    this.sampler.changed = false
    this.onSampler(this.sampler.loaded, this.sampler.playing)
  }

  /** Answers a stop straight away, even when no sound card is running. */
  record(on: boolean): void {
    if (on) {
      this.tap = this.newTap()
      return
    }
    const rest = this.tap?.rest() ?? new Float32Array(0)
    this.tap = null
    this.onRecorded(rest, this.rate, true)
  }

  private newTap(): MasterTap {
    return new MasterTap((samples) => this.onRecorded(samples, this.rate, false))
  }

  /** Planar output: 2 or 4 channels of equal length. */
  render(out: Float32Array[]): void {
    this.mixer.render(this.decks, out, this.sampler)
    this.tap?.push(out[0], out[1] ?? out[0])
    this.preview.render(out)
  }

  /** Fills `buf` with BLOCK_FRAMES frames of 4 interleaved channels. */
  renderInterleaved(buf: Float32Array): void {
    const p = this.planar
    this.render(p)
    const a = p[0]
    const b = p[1]
    const c = p[2]
    const d = p[3]
    for (let i = 0, o = 0; i < BLOCK_FRAMES; i++, o += 4) {
      buf[o] = a[i]
      buf[o + 1] = b[i]
      buf[o + 2] = c[i]
      buf[o + 3] = d[i]
    }
  }

  /** Also sends the sampler's news, if any: hosts call this often, off the render path. */
  state(): EngineState {
    this.flushSampler()
    return [
      { ...this.decks[0].state(), level: this.mixer.takeLevel(0) },
      { ...this.decks[1].state(), level: this.mixer.takeLevel(1) }
    ]
  }
}
