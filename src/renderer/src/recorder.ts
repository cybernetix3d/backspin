// Records the set: the engine hands over the master mix, the main process writes it down.
import type { Engine } from '../../audio/engine'
import type { RecordFormat } from '../../main/recording'

const FORMAT_KEY = 'record-format'

export interface RecorderView {
  on: boolean
  /** What the next recording is saved as. Kept between sessions. */
  format: RecordFormat
  /** Length safely on disk, in whole seconds. */
  seconds: number
  /** File name of the last finished recording. */
  saved: string | null
  problem: string | null
}

const PROBLEMS = {
  'disk-full': 'Not enough disk space to record',
  'cannot-write': 'Could not create the recording in your Music folder'
} as const
const WRITE_FAILED = 'Recording stopped, could not write to disk'

export class Recorder {
  private view: RecorderView = {
    on: false,
    format: localStorage.getItem(FORMAT_KEY) === 'mp3' ? 'mp3' : 'wav',
    seconds: 0,
    saved: null,
    problem: null
  }
  private busy = false
  private readonly listeners = new Set<() => void>()

  constructor(private readonly engine: Engine) {
    engine.onRecorded((samples, sampleRate, last) => void this.write(samples, sampleRate, last))
  }

  async start(): Promise<void> {
    if (this.view.on || this.busy) return
    this.busy = true
    try {
      const result = await window.api.recording.start(this.view.format)
      if (result !== 'ok') return this.patch({ problem: PROBLEMS[result] })
      this.patch({ on: true, seconds: 0, saved: null, problem: null })
      this.engine.record(true)
    } finally {
      this.busy = false
    }
  }

  /** Only between recordings. */
  setFormat(format: RecordFormat): void {
    if (this.view.on || this.busy) return
    localStorage.setItem(FORMAT_KEY, format)
    this.patch({ format })
  }

  /** The engine answers with the last piece, and the file is finished once that is written. */
  stop(): void {
    if (!this.view.on || this.busy) return
    this.busy = true
    this.engine.record(false)
  }

  private async write(samples: Float32Array, sampleRate: number, last: boolean): Promise<void> {
    try {
      const seconds = Math.floor(await window.api.recording.append(samples, sampleRate))
      if (this.view.on && seconds !== this.view.seconds) this.patch({ seconds })
    } catch {
      if (!last && this.view.on) this.engine.record(false)
      this.patch({ on: false, problem: WRITE_FAILED })
    }
    if (!last) return
    const saved = await window.api.recording.stop()
    this.busy = false
    this.patch({ on: false, saved })
  }

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
  getView = (): RecorderView => this.view
  private patch(part: Partial<RecorderView>): void {
    this.view = { ...this.view, ...part }
    for (const cb of this.listeners) cb()
  }
}
