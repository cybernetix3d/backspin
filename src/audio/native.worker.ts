/// <reference lib="webworker" />
// Engine thread for the native (Windows) sound path.
// Renders 128-frame blocks and feeds them to the native output's small buffer.
// Runs in a worker with Node integration so it can load the native module.
import type { EngineEvent, EngineRequest, OutputInfo } from '../shared/types'
import { BLOCK_FRAMES, EngineCore, OUT_CHANNELS } from './core/engine-core'

interface StreamInfo {
  deviceName: string
  exclusive: boolean
  sampleRate: number
  deviceChannels: number
  ringFrames: number
  latencyMs: number
  note: string
}
interface Native {
  listOutputs(): string[]
  openOutput(o: {
    nameContains: string
    sampleRate: number
    ringFrames: number
    sharedBlockFrames: number
    sharedOnly: boolean
    periodMs?: number
  }): StreamInfo
  write(buf: Float32Array): number
  waitForSpace(frames: number, timeoutMs: number): number
  closeOutput(): void
  stats(): { underruns: number; fillFrames: number; lateWakes: number; framesOut: number }
  boostThread(): boolean
}
declare const require: (id: string) => unknown

/**
 * Exclusive-mode sizes. The smallest that worked in short tests (3.3 ms period,
 * 288-frame buffer, 12.7 ms total) clicked about once a minute in long runs on
 * Tim's PC because Windows sometimes serves the card several ms late. These
 * leave room for that and still come in under the 20 ms target.
 */
const RING_EXCLUSIVE = 384
const PERIOD_EXCLUSIVE_MS = 5.34
/** Compatibility with older addons that don't size the shared ring automatically. */
const LEGACY_SHARED_FRAMES = 1440
const STATE_INTERVAL_MS = 15
const RETRY_MS = 1000

const post = (ev: EngineEvent): void => postMessage(ev)

let native: Native | null = null
let controllerName = 'FLX4'
/** The output the person picked, or null to use the controller when it is there. */
let chosen: string | null = null
const core = new EngineCore(48000)
core.onRecorded = (samples, sampleRate, last): void =>
  postMessage({ type: 'recorded', samples, sampleRate, last } satisfies EngineEvent, [
    samples.buffer as ArrayBuffer
  ])
core.onSampler = (loaded, playing): void => post({ type: 'sampler', loaded, playing })
const buf = new Float32Array(BLOCK_FRAMES * OUT_CHANNELS)
let output: OutputInfo | null = null
/** Once the controller has carried the sound, never fall back to the PC speakers mid-session. */
let controllerWasUsed = false
let lastState = 0
let lastStats = 0
let lastDropouts = 0
/** What the engine was last asked to do, to help explain a dropout. */
let lastCommand = 'start'
let lastCommandAt = 0
let lastHealth = 0
let lastFramesOut = 0
let worstLoopMs = 0
let lastTickAt = 0
const HEALTH_MS = 10000
let retryTimer: ReturnType<typeof setTimeout> | null = null
let running = false
let tickQueued = false
let lastNullReason = ''
/** After a plug event, look again at these delays: the sound card can show up after the MIDI port. */
const RECHECK_MS = [400, 1200, 3000]

function tryOpen(name: string, ring: number): StreamInfo | null {
  if (native === null) return null
  try {
    return native.openOutput({
      nameContains: name,
      sampleRate: 48000,
      ringFrames: ring,
      sharedBlockFrames: BLOCK_FRAMES,
      sharedOnly: name === '',
      periodMs: ring === RING_EXCLUSIVE ? PERIOD_EXCLUSIVE_MS : undefined
    })
  } catch {
    return null
  }
}

function present(name: string): boolean {
  try {
    const needle = name.toLowerCase()
    return native !== null && native.listOutputs().some((n) => n.toLowerCase().includes(needle))
  } catch {
    return false
  }
}

const controllerPresent = (): boolean => present(controllerName)

/** The output to use now: the one picked if it is plugged in, else the controller's. */
function wanted(): string | null {
  if (chosen !== null && present(chosen)) return chosen
  return controllerPresent() ? controllerName : null
}

const isControllerName = (name: string): boolean =>
  name.toLowerCase().includes(controllerName.toLowerCase())

function openBest(): void {
  if (native === null) return
  let info: StreamInfo | null = null
  let isController = false
  const name = wanted()
  if (name !== null) {
    info = tryOpen(name, RING_EXCLUSIVE)
    if (info !== null && !info.exclusive && info.ringFrames === RING_EXCLUSIVE) {
      // Older addons can fall back to shared mode with an undersized ring.
      native.closeOutput()
      info = tryOpen(name, LEGACY_SHARED_FRAMES)
    }
    isController = info !== null && isControllerName(info.deviceName)
  }
  // A picked output is never swapped for the PC speakers; neither is the controller once used.
  if (info === null && !controllerWasUsed && chosen === null)
    info = tryOpen('', LEGACY_SHARED_FRAMES)
  if (info === null) {
    output = null
    const reason = controllerWasUsed ? 'controller-lost' : 'no-device'
    if (reason !== lastNullReason) post({ type: 'output', info: null, reason })
    lastNullReason = reason
    scheduleRetry()
    return
  }
  lastNullReason = ''
  lastDropouts = 0
  lastHealth = 0
  lastTickAt = 0
  if (isController) controllerWasUsed = true
  native.boostThread()
  core.setOutputRate(info.sampleRate)
  output = {
    kind: 'native',
    deviceName: info.deviceName,
    controller: isController,
    exclusive: info.exclusive,
    channels: info.deviceChannels,
    sampleRate: info.sampleRate,
    latencyMs: info.latencyMs
  }
  post({ type: 'output', info: output, reason: info.note })
  if (!running) {
    running = true
    next()
  }
}

function scheduleRetry(): void {
  if (retryTimer !== null) return
  retryTimer = setTimeout(() => {
    retryTimer = null
    if (output === null) openBest()
  }, RETRY_MS)
}

function postState(): void {
  const now = performance.now()
  if (now - lastState < STATE_INTERVAL_MS) return
  lastState = now
  post({ type: 'state', state: core.state() })
  if (now - lastStats > 1000 && native !== null) {
    lastStats = now
    const st = native.stats()
    // A dropout is either us failing to feed the buffer, or the card being served late.
    const count = st.underruns + st.lateWakes
    if (now - lastHealth >= HEALTH_MS) {
      if (lastHealth > 0) {
        post({
          type: 'health',
          framesPerSec: Math.round((st.framesOut - lastFramesOut) / ((now - lastHealth) / 1000)),
          lateWakes: st.lateWakes,
          underruns: st.underruns,
          worstLoopMs: Math.round(worstLoopMs * 10) / 10
        })
      }
      lastHealth = now
      lastFramesOut = st.framesOut
      worstLoopMs = 0
    }
    if (count !== lastDropouts) {
      lastDropouts = count
      post({
        type: 'dropouts',
        count,
        lastCommand,
        msSinceCommand: Math.round(now - lastCommandAt)
      })
    }
  }
}

// Yield to the message queue between blocks so commands get through.
const chan = new MessageChannel()
chan.port1.onmessage = tick
function next(): void {
  if (tickQueued) return // never run two loops at once
  tickQueued = true
  chan.port2.postMessage(0)
}

function tick(): void {
  tickQueued = false
  if (native === null || output === null) {
    running = false
    return
  }
  const free = native.waitForSpace(BLOCK_FRAMES, 20)
  if (free === -2) {
    // The device went away (unplugged, or taken by another program).
    try {
      native.closeOutput()
    } catch {
      /* already gone */
    }
    output = null
    running = false
    lastNullReason = controllerWasUsed ? 'controller-lost' : 'device-lost'
    post({ type: 'output', info: null, reason: lastNullReason })
    post({ type: 'state', state: core.state() })
    scheduleRetry()
    return
  }
  if (free >= BLOCK_FRAMES) {
    core.renderInterleaved(buf)
    native.write(buf)
    const t = performance.now()
    if (lastTickAt > 0 && t - lastTickAt > worstLoopMs) worstLoopMs = t - lastTickAt
    lastTickAt = t
  }
  postState()
  next()
}

function reopen(): void {
  try {
    native?.closeOutput()
  } catch {
    /* ignore */
  }
  output = null
  running = false
  openBest()
}

/** Move to the picked output or the controller when it appears; reopen if there is no output. */
function recheckDevices(): void {
  if (output === null) {
    openBest()
    return
  }
  const name = wanted()
  if (name !== null && !output.deviceName.toLowerCase().includes(name.toLowerCase())) reopen()
}

onmessage = (ev: MessageEvent<EngineRequest>): void => {
  const m = ev.data
  if (m.type === 'cmd') {
    if (!['scratchMove', 'nudge', 'setRate', 'mixer'].includes(m.cmd.type)) {
      lastCommand = m.cmd.type
      lastCommandAt = performance.now()
    }
    if (!core.apply(m.cmd) && m.cmd.type === 'load') post({ type: 'loadRefused', deck: m.cmd.deck })
    // With no sound card the loop is stopped, so report changes directly.
    if (output === null) post({ type: 'state', state: core.state() })
  } else if (m.type === 'record') {
    core.record(m.on)
  } else if (m.type === 'devicesChanged') {
    recheckDevices()
    for (const ms of RECHECK_MS) setTimeout(recheckDevices, ms)
  } else if (m.type === 'listOutputs') {
    let names: string[] = []
    try {
      names = native?.listOutputs() ?? []
    } catch {
      /* none */
    }
    post({ type: 'outputs', names })
  } else if (m.type === 'chooseOutput') {
    chosen = m.name
    // Picking an output on purpose may move off the controller.
    controllerWasUsed = false
    reopen()
  } else if (m.type === 'init') {
    controllerName = m.controllerName
    chosen = m.chosen
    try {
      if (m.addon === null) throw new Error('no native module')
      native = require(m.addon) as Native
      native.listOutputs() // throws on platforms the module is not built for
    } catch (err) {
      native = null
      post({ type: 'fatal', message: String(err instanceof Error ? err.message : err) })
      return
    }
    openBest()
  }
}
