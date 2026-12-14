import type {
  DeckId,
  EngineCommand,
  EngineEvent,
  EngineRequest,
  EngineState,
  OutputInfo
} from '../shared/types'
import NativeWorker from './native.worker?worker'
import workletUrl from './worklet/engine.worklet?worker&url'

const EMPTY_DECK = {
  loaded: false,
  playing: false,
  positionSec: 0,
  durationSec: 0,
  cueSec: 0,
  rate: 1,
  scratching: false
}

export interface EngineOptions {
  /** Absolute path of the native output module, or null to use browser audio. */
  nativeAddon: string | null
  /** Part of the controller's sound card name, e.g. "FLX4". */
  controllerName: string
}

type OutputListener = (info: OutputInfo | null, reason: string) => void

/**
 * The page's handle on the sound engine. The engine itself runs on its own
 * thread; this only passes commands in and state out.
 */
export class Engine {
  /** Latest state, replaced about 60 times a second. Read this from animation frames. */
  state: EngineState = [{ ...EMPTY_DECK }, { ...EMPTY_DECK }]
  /** Time `state` arrived (performance.now), for smoothing positions between updates. */
  stateAt = 0
  output: OutputInfo | null = null
  /** Times the sound has dropped out on the current output. */
  dropouts = 0

  private readonly stateListeners = new Set<(s: EngineState) => void>()
  private readonly outputListeners = new Set<OutputListener>()
  private readonly refusedListeners = new Set<(deck: DeckId) => void>()
  private readonly dropoutListeners = new Set<(count: number) => void>()
  private post: (req: EngineRequest, transfer?: Transferable[]) => void = () => {}

  static async create(options: EngineOptions): Promise<Engine> {
    const engine = new Engine()
    if (options.nativeAddon !== null && (await engine.startNative(options))) return engine
    await engine.startWeb()
    return engine
  }

  /** Resolves true if the native module loaded; false means use browser audio. */
  private startNative(options: EngineOptions): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false
      const settle = (ok: boolean): void => {
        if (settled) return
        settled = true
        if (!ok) worker.terminate()
        resolve(ok)
      }
      const worker = new NativeWorker()
      worker.onerror = (): void => settle(false)
      worker.onmessage = (ev: MessageEvent<EngineEvent>): void => {
        if (ev.data.type === 'fatal') {
          settle(false)
          return
        }
        this.receive(ev.data)
        settle(true)
      }
      this.post = (req, transfer) => worker.postMessage(req, transfer ?? [])
      this.post({ type: 'init', addon: options.nativeAddon, controllerName: options.controllerName })
      setTimeout(() => settle(false), 4000)
    })
  }

  private async startWeb(): Promise<void> {
    const context = new AudioContext({ latencyHint: 'interactive' })
    await context.audioWorklet.addModule(workletUrl)
    const node = new AudioWorkletNode(context, 'dj-engine', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2]
    })
    node.port.onmessage = (ev: MessageEvent<EngineEvent>): void => this.receive(ev.data)
    node.connect(context.destination)
    this.post = (req, transfer) => node.port.postMessage(req, transfer ?? [])
    const report = (): void => {
      this.receive({
        type: 'output',
        info: {
          kind: 'web',
          deviceName: 'Default output',
          controller: false,
          exclusive: false,
          channels: 2,
          sampleRate: context.sampleRate,
          latencyMs: (context.baseLatency + (context.outputLatency || 0)) * 1000
        },
        reason: ''
      })
    }
    report()
    // Browsers keep audio suspended until the first click or key press.
    if (context.state !== 'running') {
      const resume = (): void => {
        void context.resume().then(report)
        removeEventListener('pointerdown', resume)
        removeEventListener('keydown', resume)
      }
      addEventListener('pointerdown', resume)
      addEventListener('keydown', resume)
    }
  }

  private receive(ev: EngineEvent): void {
    if (ev.type === 'state') {
      this.state = ev.state
      this.stateAt = performance.now()
      for (const cb of this.stateListeners) cb(ev.state)
    } else if (ev.type === 'output') {
      this.output = ev.info
      for (const cb of this.outputListeners) cb(ev.info, ev.reason)
      if (ev.info !== null) this.dropouts = 0
      console.info('[audio] output ' + JSON.stringify(ev.info) + ' ' + ev.reason)
      for (const cb of this.dropoutListeners) cb(this.dropouts)
    } else if (ev.type === 'dropouts') {
      this.dropouts = ev.count
      console.info(`[audio] ${new Date().toLocaleTimeString()} dropouts ${ev.count}, ${ev.msSinceCommand} ms after ${ev.lastCommand}`)
      for (const cb of this.dropoutListeners) cb(ev.count)
    } else if (ev.type === 'health') {
      console.info(`[audio] ${new Date().toLocaleTimeString()} health ${JSON.stringify(ev)}`)
    } else if (ev.type === 'loadRefused') {
      for (const cb of this.refusedListeners) cb(ev.deck)
    }
  }

  send(cmd: EngineCommand): void {
    // Track audio is handed over, not copied: these buffers are unusable here afterwards.
    const transfer = cmd.type === 'load' ? cmd.channels.map((c) => c.buffer as ArrayBuffer) : undefined
    this.post({ type: 'cmd', cmd }, transfer)
  }

  /** Tell the engine a controller was plugged in or removed. */
  devicesChanged(): void {
    this.post({ type: 'devicesChanged' })
  }

  subscribe(cb: (s: EngineState) => void): () => void {
    this.stateListeners.add(cb)
    return () => this.stateListeners.delete(cb)
  }

  onOutput(cb: OutputListener): () => void {
    this.outputListeners.add(cb)
    cb(this.output, '')
    return () => this.outputListeners.delete(cb)
  }

  onDropouts(cb: (count: number) => void): () => void {
    this.dropoutListeners.add(cb)
    return () => this.dropoutListeners.delete(cb)
  }

  onLoadRefused(cb: (deck: DeckId) => void): () => void {
    this.refusedListeners.add(cb)
    return () => this.refusedListeners.delete(cb)
  }
}
