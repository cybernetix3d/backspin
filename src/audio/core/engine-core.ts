import type { EngineCommand, EngineState } from '../../shared/types'
import { Mixer } from './mix'
import { DeckTransport } from './transport'

export const BLOCK_FRAMES = 128
export const OUT_CHANNELS = 4

/**
 * The whole sound engine with no ties to any sound card or thread:
 * two decks, commands in, audio blocks and state out.
 * Hosted by the native output worker on Windows and by an audio worklet elsewhere.
 */
export class EngineCore {
  readonly decks: [DeckTransport, DeckTransport]
  private readonly mixer: Mixer
  private readonly planar: Float32Array[]

  constructor(outputSampleRate: number) {
    this.decks = [new DeckTransport(outputSampleRate), new DeckTransport(outputSampleRate)]
    this.mixer = new Mixer(outputSampleRate)
    this.planar = []
    for (let c = 0; c < OUT_CHANNELS; c++) this.planar.push(new Float32Array(BLOCK_FRAMES))
  }

  /** Called when the sound card changes; playback carries on from the same spot. */
  setOutputRate(rate: number): void {
    this.decks[0].setOutputRate(rate)
    this.decks[1].setOutputRate(rate)
    this.mixer.setRate(rate)
  }

  /** Returns false only when a load was refused. Malformed commands are ignored. */
  apply(cmd: EngineCommand): boolean {
    if (cmd === null || typeof cmd !== 'object') return true
    if (cmd.type === 'mixer') {
      this.mixer.set(cmd.positions)
      return true
    }
    const deck = this.decks[cmd.deck]
    if (deck === undefined) return true
    if (cmd.type === 'fx') {
      this.mixer.setFx(cmd.deck, cmd.fx)
      return true
    }
    if (cmd.type === 'load') return deck.load(cmd.channels, cmd.sampleRate)
    deck.apply(cmd)
    return true
  }

  /** Planar output: 2 or 4 channels of equal length. */
  render(out: Float32Array[]): void {
    this.mixer.render(this.decks, out)
  }

  /** Fills `buf` with BLOCK_FRAMES frames of 4 interleaved channels. */
  renderInterleaved(buf: Float32Array): void {
    const p = this.planar
    this.mixer.render(this.decks, p)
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

  state(): EngineState {
    return [
      { ...this.decks[0].state(), level: this.mixer.takeLevel(0) },
      { ...this.decks[1].state(), level: this.mixer.takeLevel(1) }
    ]
  }
}
