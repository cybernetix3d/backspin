import type {
  DeckId,
  EngineCommand,
  EngineEvent,
  EngineRequest,
  EngineState,
  OutputInfo
} from '../shared/types'
import { OUT_CHANNELS } from './core/engine-core'
import NativeWorker from './native.worker?worker'
import workletUrl from './worklet/engine.worklet?worker&url'

/** AudioContext.setSinkId exists in Chromium but is not in TypeScript's types yet. */
type SinkableContext = AudioContext & { setSinkId(id: string): Promise<void> }

/** The sound outputs, leaving out Windows' "default" and "communications" stand-ins. */
async function outputDevices(): Promise<MediaDeviceInfo[]> {
  const outs = (await navigator.mediaDevices.enumerateDevices()).filter(
    (d) => d.kind === 'audiooutput'
  )
  if (outs.length > 0 && outs.every((d) => d.label === '')) {
    console.warn('[audio] output names are hidden, using the default output')
  }
  return outs.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications')
}

/**
 * The output to play through: the one picked if it is plugged in, else the controller's,
 * else null for the default output.
 */
async function findOutputDevice(
  controllerName: string,
  chosen: string | null
): Promise<MediaDeviceInfo | null> {
  const outs = await outputDevices()
  const named = (name: string): MediaDeviceInfo | undefined =>
    outs.find((d) => d.label.toLowerCase().includes(name.toLowerCase()))
  return (chosen === null ? undefined : named(chosen)) ?? named(controllerName) ?? null
}

const EMPTY_DECK = {
  loaded: false,
  playing: false,
  positionSec: 0,
  durationSec: 0,
  cueSec: 0,
  rate: 1,
  scratching: false,
  looping: false,
  loopStartSec: 0,
  loopEndSec: 0,
  level: 0,
  keyLock: false,
  keyShift: 0
}

export interface EngineOptions {
  /** Absolute path of the native output module, or null to use browser audio. */
  nativeAddon: string | null
  /** Part of the controller's sound card name, e.g. "FLX4". */
  controllerName: string
  /** Browser path only: latencyHint for the AudioContext, in seconds or a named hint. */
  webLatency?: AudioContextLatencyCategory | number
  /** The output the person picked last time, by name, or null to follow the controller. */
  chosenOutput?: string | null
}

/**
 * Browser path default: ask for the smallest buffer Chromium allows (one 128-frame block).
 * On the M2 with the FLX4 this measured about 11 ms in all, against about 20 ms for 'interactive'.
 */
const WEB_LATENCY_DEFAULT = 0.001

/** Chromium's playback figures (AudioContext.playbackStats), not yet in TypeScript's types. */
interface PlaybackStats {
  underrunEvents: number
  underrunDuration: number
  averageLatency: number
  maximumLatency: number
}

type RecordedListener = (samples: Float32Array, sampleRate: number, last: boolean) => void
type OutputListener = (info: OutputInfo | null, reason: string) => void
type SamplerListener = (sampler: { loaded: boolean[]; playing: boolean[] }) => void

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
  /** Which of the 8 sampler slots are loaded, and which are sounding (or waiting for their beat). */
  sampler: { loaded: boolean[]; playing: boolean[] } = {
    loaded: new Array<boolean>(8).fill(false),
    playing: new Array<boolean>(8).fill(false)
  }

  private readonly stateListeners = new Set<(s: EngineState) => void>()
  private readonly outputListeners = new Set<OutputListener>()
  private readonly refusedListeners = new Set<(deck: DeckId) => void>()
  private readonly dropoutListeners = new Set<(count: number) => void>()
  private readonly samplerListeners = new Set<SamplerListener>()
  private recorded: RecordedListener = () => {}
  private post: (req: EngineRequest, transfer?: Transferable[]) => void = () => {}
  /** Answers the outputs list: the native path asks its thread, the browser path asks Chromium. */
  private listing: () => Promise<string[]> = () => Promise.resolve([])
  private outputsWaiting: ((names: string[]) => void)[] = []

  static async create(options: EngineOptions): Promise<Engine> {
    const engine = new Engine()
    if (options.nativeAddon !== null && (await engine.startNative(options))) return engine
    await engine.startWeb(
      options.controllerName,
      options.webLatency ?? WEB_LATENCY_DEFAULT,
      options.chosenOutput ?? null
    )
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
      this.listing = () =>
        new Promise((done) => {
          this.outputsWaiting.push(done)
          this.post({ type: 'listOutputs' })
        })
      this.post({
        type: 'init',
        addon: options.nativeAddon,
        controllerName: options.controllerName,
        chosen: options.chosenOutput ?? null
      })
      setTimeout(() => settle(false), 4000)
    })
  }

  private async startWeb(
    controllerName: string,
    latencyHint: AudioContextLatencyCategory | number,
    chosenAtStart: string | null
  ): Promise<void> {
    let chosen = chosenAtStart
    let device = await findOutputDevice(controllerName, chosen)
    this.listing = async () => [...new Set((await outputDevices()).map((d) => d.label))]
    const context = new AudioContext({
      latencyHint,
      ...(device !== null ? { sinkId: device.deviceId } : {})
    })
    // Build the processor and its delay buffers before asking the device for live frames.
    // A browser waiting for a user gesture still resumes through the handlers below.
    const running = context.state === 'running'
    if (running) await context.suspend()
    await context.audioWorklet.addModule(workletUrl)
    // The engine always renders 4 channels: master on 1-2, headphones on 3-4.
    // On a stereo output, 'discrete' simply drops 3-4.
    const node = new AudioWorkletNode(context, 'dj-engine', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [OUT_CHANNELS]
    })
    node.port.onmessage = (ev: MessageEvent<EngineEvent>): void => this.receive(ev.data)
    const dest = context.destination
    const fitChannels = (): void => {
      dest.channelCount = Math.min(OUT_CHANNELS, dest.maxChannelCount)
      dest.channelCountMode = 'explicit'
      dest.channelInterpretation = 'discrete'
    }
    fitChannels()
    node.connect(dest)
    if (running) await context.resume()
    let lastCommand = 'start'
    let lastCommandAt = performance.now()
    this.post = (req, transfer) => {
      if (req.type === 'devicesChanged') {
        void follow('controller changed')
        return
      }
      if (req.type === 'chooseOutput') {
        chosen = req.name
        void follow('output picked')
        return
      }
      if (req.type === 'cmd') {
        lastCommand = req.cmd.type
        lastCommandAt = performance.now()
      }
      node.port.postMessage(req, transfer ?? [])
    }
    const latencyMs = (): number => (context.baseLatency + (context.outputLatency || 0)) * 1000
    const stats = (): PlaybackStats | undefined =>
      (context as AudioContext & { playbackStats?: PlaybackStats }).playbackStats
    // Underruns are counted from when the current output opened.
    let underrunBase = stats()?.underrunEvents ?? 0
    const report = (reason = ''): void => {
      underrunBase = stats()?.underrunEvents ?? 0
      this.receive({
        type: 'output',
        info: {
          kind: 'web',
          deviceName: device?.label ?? 'Default output',
          controller:
            device !== null && device.label.toLowerCase().includes(controllerName.toLowerCase()),
          exclusive: false,
          channels: dest.channelCount,
          sampleRate: context.sampleRate,
          latencyMs: latencyMs()
        },
        reason
      })
    }
    // Move to the picked output or the controller when it is plugged in, back to the default
    // when it goes.
    let following = Promise.resolve()
    const follow = (reason: string): Promise<void> =>
      (following = following.then(async () => {
        const next = await findOutputDevice(controllerName, chosen)
        if ((next?.deviceId ?? '') === (device?.deviceId ?? '')) return
        try {
          await (context as SinkableContext).setSinkId(next?.deviceId ?? '')
          device = next
          fitChannels()
          report(reason)
        } catch (err) {
          console.warn('[audio] could not switch output: ' + String(err))
        }
      }))
    navigator.mediaDevices.addEventListener('devicechange', () => void follow('devices changed'))
    report()
    // Browsers keep audio suspended until the first click or key press.
    if (context.state !== 'running') {
      const resume = (): void => {
        void context.resume().then(() => report())
        removeEventListener('pointerdown', resume)
        removeEventListener('keydown', resume)
      }
      addEventListener('pointerdown', resume)
      addEventListener('keydown', resume)
    }
    // Once a second: count dropouts, and correct the delay figure, which the browser only
    // knows once sound is flowing (it reads 0 for the sound card's part at the start).
    let seconds = 0
    setInterval(() => {
      const s = stats()
      const count = s === undefined ? 0 : s.underrunEvents - underrunBase
      if (count !== this.dropouts) {
        this.receive({
          type: 'dropouts',
          count,
          lastCommand,
          msSinceCommand: Math.round(performance.now() - lastCommandAt)
        })
      }
      const now = latencyMs()
      if (this.output !== null && Math.abs(now - this.output.latencyMs) >= 0.5) {
        this.refreshOutput({ ...this.output, latencyMs: now }, 'delay measured')
      }
      if (++seconds % 10 === 0 && s !== undefined) {
        console.info(
          `[audio] ${new Date().toLocaleTimeString()} health ` +
            JSON.stringify({
              latencyMs: +now.toFixed(1),
              averageLatencyMs: +(s.averageLatency * 1000).toFixed(1),
              maximumLatencyMs: +(s.maximumLatency * 1000).toFixed(1),
              underruns: count,
              underrunMs: +(s.underrunDuration * 1000).toFixed(1)
            })
        )
      }
    }, 1000)
  }

  /** Update the output's figures without restarting the dropout count. */
  private refreshOutput(info: OutputInfo, reason: string): void {
    this.output = info
    for (const cb of this.outputListeners) cb(info, reason)
    console.info('[audio] output ' + JSON.stringify(info) + ' ' + reason)
  }

  private receive(ev: EngineEvent): void {
    if (ev.type === 'state') {
      this.state = ev.state
      this.stateAt = performance.now()
      for (const cb of this.stateListeners) cb(ev.state)
    } else if (ev.type === 'recorded') {
      this.recorded(ev.samples, ev.sampleRate, ev.last)
    } else if (ev.type === 'output') {
      this.output = ev.info
      for (const cb of this.outputListeners) cb(ev.info, ev.reason)
      if (ev.info !== null) this.dropouts = 0
      console.info('[audio] output ' + JSON.stringify(ev.info) + ' ' + ev.reason)
      for (const cb of this.dropoutListeners) cb(this.dropouts)
    } else if (ev.type === 'dropouts') {
      this.dropouts = ev.count
      console.info(
        `[audio] ${new Date().toLocaleTimeString()} dropouts ${ev.count}, ${ev.msSinceCommand} ms after ${ev.lastCommand}`
      )
      for (const cb of this.dropoutListeners) cb(ev.count)
    } else if (ev.type === 'health') {
      console.info(`[audio] ${new Date().toLocaleTimeString()} health ${JSON.stringify(ev)}`)
    } else if (ev.type === 'outputs') {
      const waiting = this.outputsWaiting
      this.outputsWaiting = []
      for (const done of waiting) done(ev.names)
    } else if (ev.type === 'loadRefused') {
      for (const cb of this.refusedListeners) cb(ev.deck)
    } else if (ev.type === 'sampler') {
      this.sampler = { loaded: ev.loaded, playing: ev.playing }
      for (const cb of this.samplerListeners) cb(this.sampler)
    }
  }

  send(cmd: EngineCommand): void {
    // Hand over audio once per buffer, even if channels share storage.
    const transfer =
      cmd.type === 'load' || cmd.type === 'sampleLoad' || cmd.type === 'preview'
        ? [...new Set(cmd.channels.map((c) => c.buffer as ArrayBuffer))]
        : undefined
    this.post({ type: 'cmd', cmd }, transfer)
  }

  /** Start or stop handing the master mix to the `onRecorded` listener. */
  record(on: boolean): void {
    this.post({ type: 'record', on })
  }
  onRecorded(cb: RecordedListener): void {
    this.recorded = cb
  }

  /** The names of the sound outputs there are now. */
  listOutputs(): Promise<string[]> {
    return this.listing()
  }

  /** Play through this output, by name, or null to follow the controller as before. */
  chooseOutput(name: string | null): void {
    this.post({ type: 'chooseOutput', name })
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

  /** Called with the sampler's slots now and whenever they change. */
  onSampler(cb: SamplerListener): () => void {
    this.samplerListeners.add(cb)
    cb(this.sampler)
    return () => this.samplerListeners.delete(cb)
  }

  onLoadRefused(cb: (deck: DeckId) => void): () => void {
    this.refusedListeners.add(cb)
    return () => this.refusedListeners.delete(cb)
  }
}
