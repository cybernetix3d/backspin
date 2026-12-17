// Engine thread for the built-in browser audio path (macOS for now, and any
// machine where the native output is unavailable). Same engine, different host.
import type { EngineEvent, EngineRequest } from '../../shared/types'
import { EngineCore } from '../core/engine-core'

declare const sampleRate: number
declare function registerProcessor(name: string, ctor: unknown): void
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}

class EngineProcessor extends AudioWorkletProcessor {
  private readonly core = new EngineCore(sampleRate)
  private blocksSinceState = 0
  private readonly blocksPerState = Math.max(1, Math.round((sampleRate * 0.015) / 128))

  constructor() {
    super()
    this.core.onRecorded = (samples, rate, last): void =>
      this.port.postMessage(
        { type: 'recorded', samples, sampleRate: rate, last } satisfies EngineEvent,
        [samples.buffer as ArrayBuffer]
      )
    this.core.onSampler = (loaded, playing): void => this.send({ type: 'sampler', loaded, playing })
    this.port.onmessage = (ev: MessageEvent<EngineRequest>): void => {
      const m = ev.data
      if (m.type === 'record') this.core.record(m.on)
      if (m.type !== 'cmd') return
      if (!this.core.apply(m.cmd) && m.cmd.type === 'load')
        this.send({ type: 'loadRefused', deck: m.cmd.deck })
    }
  }

  private send(ev: EngineEvent): void {
    this.port.postMessage(ev)
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0]
    if (out.length === 0) return true
    this.core.render(out)
    if (++this.blocksSinceState >= this.blocksPerState) {
      this.blocksSinceState = 0
      this.send({ type: 'state', state: this.core.state() })
    }
    return true
  }
}

registerProcessor('dj-engine', EngineProcessor)
