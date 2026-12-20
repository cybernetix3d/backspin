import type { DeckState, EngineCommand } from '../../shared/types'
import { Stretcher } from './stretch'

/** Starts, stops and jumps are smoothed over this long so they never click. */
const RAMP_SECONDS = 0.005
/** A jog movement is spread over this long so scratching is smooth, not stepped. */
const SCRATCH_SPREAD_SECONDS = 0.008

type TransportCommand = Exclude<
  EngineCommand,
  {
    type:
      | 'load'
      | 'mixer'
      | 'fx'
      | 'build'
      | 'buildOff'
      | 'preview'
      | 'previewStop'
      | 'sampleLoad'
      | 'sampleClear'
      | 'samplePlay'
      | 'sampleStop'
      | 'samplerVolume'
  }
>

/**
 * One deck's playback: where it is in the track, how fast it moves, and the
 * audio that comes out. Pure maths with no browser dependencies.
 *
 * `process` runs on the audio thread: it must never allocate.
 * Positions are kept in source samples (fractional).
 */
export class DeckTransport {
  private outRate = 0
  private rampStep = 0
  private scratchSpreadFrames = 1

  private left: Float32Array | null = null
  private right: Float32Array | null = null
  private length = 0
  private srcRate = 0
  /** Source samples advanced per output frame at rate 1. */
  private ratio = 1

  private pos = 0
  private cue = 0
  private rate = 1
  private bend = 0
  private playing = false
  private ended = false
  /** Cue button held at the cue point: sounds like playing, returns on release. */
  private cueHold = false

  private looping = false
  private loopStart = 0
  private loopEnd = 0

  private scratching = false
  private scratchPending = 0
  private scratchRemain = 0

  /** Key lock (master tempo): the rate changes the tempo only. */
  private keyLock = false
  /** Semitones, and the same as a speed ratio. */
  private keyShift = 0
  private shiftRatio = 1
  /** Tempo and pitch apart: used for key lock and key shift, never while scratching. */
  private readonly stretch: Stretcher
  /** 0 = plain resampling, 1 = through the stretcher, cross-faded between when switching. */
  private stretchMix = 0

  /** Gain of the main read position, ramped between 0 and 1. */
  private gain = 0
  private lastL = 0
  private lastR = 0
  /** After a jump the last sample heard fades out here while the new spot fades in. */
  private tailL = 0
  private tailR = 0
  private tailGain = 0

  constructor(outputSampleRate: number) {
    this.stretch = new Stretcher(outputSampleRate, outputSampleRate)
    this.setOutputRate(outputSampleRate)
  }

  /** The sound card changed rate. Position, in track time, is unaffected. */
  setOutputRate(outputSampleRate: number): void {
    if (!(outputSampleRate > 0)) return
    this.outRate = outputSampleRate
    this.rampStep = 1 / (RAMP_SECONDS * outputSampleRate)
    this.scratchSpreadFrames = Math.max(1, Math.round(SCRATCH_SPREAD_SECONDS * outputSampleRate))
    if (this.srcRate > 0) this.ratio = this.srcRate / outputSampleRate
    this.stretch.setRates(outputSampleRate, this.srcRate)
    this.stretch.reset(this.pos)
  }

  /** Returns false, changing nothing, if the deck is playing (load lock). */
  load(channels: Float32Array[], sampleRate: number, autoplay = false): boolean {
    if (this.playing || this.cueHold || (autoplay && this.scratching)) return false
    if (channels.length === 0 || channels[0].length === 0 || !(sampleRate > 0)) return false
    this.left = channels[0]
    this.right = channels.length > 1 ? channels[1] : channels[0]
    this.length = Math.min(this.left.length, this.right.length)
    this.srcRate = sampleRate
    this.ratio = sampleRate / this.outRate
    this.stretch.setRates(this.outRate, sampleRate)
    this.cue = 0
    this.clearLoop()
    this.scratching = false
    this.playing = autoplay
    this.scratchPending = 0
    this.scratchRemain = 0
    this.jump(0)
    return true
  }

  eject(): void {
    this.playing = false
    this.cueHold = false
    this.scratching = false
    this.scratchPending = 0
    this.scratchRemain = 0
    this.jump(0)
    this.left = null
    this.right = null
    this.length = 0
    this.srcRate = 0
    this.cue = 0
    this.clearLoop()
  }

  private clearLoop(): void {
    this.looping = false
    this.loopStart = 0
    this.loopEnd = 0
  }

  /** Jumping out of a loop leaves it; jumping around inside keeps it. */
  private leaveLoopIfOutside(): void {
    if (this.pos < this.loopStart || this.pos >= this.loopEnd) this.looping = false
  }

  get positionSec(): number {
    return this.srcRate > 0 ? this.pos / this.srcRate : 0
  }
  get speed(): number {
    return this.rate
  }
  /** Track seconds per second right now, nudge included; 0 when stopped or scratching. */
  get tempo(): number {
    return !this.scratching && (this.playing || this.cueHold) ? this.rate + this.bend : 0
  }

  apply(cmd: TransportCommand): void {
    if (cmd.type === 'eject') {
      this.eject()
      return
    }
    if (cmd.type === 'setRate') {
      if (Number.isFinite(cmd.rate)) this.rate = cmd.rate
      return
    }
    if (cmd.type === 'nudge') {
      if (Number.isFinite(cmd.bend)) this.bend = cmd.bend
      return
    }
    if (cmd.type === 'keyLock') {
      this.keyLock = cmd.on === true
      return
    }
    if (cmd.type === 'keyShift') {
      if (!Number.isFinite(cmd.semitones)) return
      this.keyShift = Math.max(-12, Math.min(12, Math.round(cmd.semitones)))
      this.shiftRatio = Math.pow(2, this.keyShift / 12)
      return
    }
    if (this.left === null) return

    switch (cmd.type) {
      case 'play':
        if (this.pos >= this.length) return
        this.cueHold = false
        this.playing = true
        return
      case 'pause':
        this.playing = false
        return
      case 'cueDown':
        if (this.playing || this.pos >= this.length) {
          // At the very end there is nothing to preview or mark: go back to the cue.
          this.playing = false
          this.jump(this.cue)
          this.leaveLoopIfOutside()
        } else if (Math.abs(this.pos - this.cue) < 0.5) {
          if (this.pos < this.length) this.cueHold = true
        } else {
          this.cue = this.pos
        }
        return
      case 'cueUp':
        if (this.cueHold) {
          this.cueHold = false
          this.jump(this.cue)
        }
        return
      case 'seek':
        if (Number.isFinite(cmd.seconds)) this.jump(cmd.seconds * this.srcRate)
        this.leaveLoopIfOutside()
        return
      case 'shift': {
        if (!Number.isFinite(cmd.seconds)) return
        let to = this.pos + cmd.seconds * this.srcRate
        if (cmd.syncBeatSec === undefined) {
          this.jump(to)
          this.leaveLoopIfOutside()
          return
        }
        // The loop may have wrapped since the page requested sync. Check the live position.
        const beat = cmd.syncBeatSec * this.srcRate
        if (!this.playing || this.scratching || !Number.isFinite(beat) || beat <= 0) return
        const start = this.looping && this.pos >= this.loopStart ? this.loopStart : 0
        const end = this.looping ? this.loopEnd : this.length
        if (to < start) to += beat
        else if (to >= end) to -= beat
        if (to >= start && to < end) this.jump(to)
        return
      }
      case 'hotCue': {
        let to = cmd.seconds * this.srcRate
        if (!(to >= 0 && to < this.length)) return
        const grid = cmd.grid
        if (this.playing && grid !== undefined && grid.beatSec > 0) {
          // Land at the same point in the beat as now, so the jump stays in time.
          const phase = (sec: number): number => (sec - grid.firstBeatSec) / grid.beatSec
          const apart = phase(this.pos / this.srcRate) - phase(cmd.seconds)
          const beat = grid.beatSec * this.srcRate
          to += (apart - Math.round(apart)) * beat
          if (to < 0) to += beat
          if (!(to < this.length)) return
        }
        this.jump(to)
        this.leaveLoopIfOutside()
        if (cmd.gate === true && !this.playing) {
          // Plays while the pad is held; cueUp returns here. The cue point follows, as on a CDJ.
          this.cue = to
          this.cueHold = true
          return
        }
        this.cueHold = false
        this.playing = true
        return
      }
      case 'setCue': {
        const to = cmd.seconds * this.srcRate
        if (this.playing || this.cueHold || !(to >= 0 && to < this.length)) return
        this.jump(to)
        this.cue = to
        return
      }
      case 'loop': {
        const start = Math.max(0, cmd.startSec * this.srcRate)
        const end = Math.min(this.length, cmd.endSec * this.srcRate)
        // A loop shorter than the smoothing on each jump would never be heard.
        if (!(end - start >= this.srcRate * RAMP_SECONDS * 2)) return
        this.loopStart = start
        this.loopEnd = end
        this.looping = true
        if (this.pos >= end) this.jump(start + ((this.pos - start) % (end - start)))
        return
      }
      case 'loopOff':
        this.looping = false
        return
      case 'scratchStart':
        this.ended = false
        this.scratching = true
        this.scratchPending = 0
        this.scratchRemain = 0
        return
      case 'scratchMove':
        if (this.scratching && Number.isFinite(cmd.seconds)) {
          this.scratchPending += cmd.seconds * this.srcRate
          this.scratchRemain = this.scratchSpreadFrames
        }
        return
      case 'scratchEnd':
        this.scratching = false
        this.scratchPending = 0
        this.scratchRemain = 0
        return
    }
  }

  /** Fills both buffers completely; silence when nothing is sounding. */
  process(outL: Float32Array, outR: Float32Array): void {
    const n = outL.length
    const left = this.left
    const right = this.right
    if (left === null || right === null) {
      for (let i = 0; i < n; i++) {
        outL[i] = 0
        outR[i] = 0
      }
      return
    }
    const len = this.length
    const last = len - 1
    const rampStep = this.rampStep
    // Scratching always resamples, so it sounds like vinyl even with key lock on.
    const stretching = !this.scratching && (this.keyLock || this.keyShift !== 0)
    const stretch = this.stretch

    for (let i = 0; i < n; i++) {
      // How far this frame moves, and whether anything should be heard.
      let step = 0
      if (this.scratching) {
        if (this.scratchRemain > 0) {
          step = this.scratchPending / this.scratchRemain
          this.scratchPending -= step
          this.scratchRemain--
        }
      } else if (this.playing || this.cueHold) {
        step = (this.rate + this.bend) * this.ratio
      }
      const sounding = step !== 0

      let gain = this.gain
      // Coming in from silence: start the stretcher where the deck is.
      if (gain === 0 && sounding) stretch.reset(this.pos)
      let mix = this.stretchMix
      if (stretching) {
        if (mix === 0) stretch.reset(this.pos)
        if (mix < 1) mix = Math.min(1, mix + rampStep)
      } else if (mix > 0) {
        mix = Math.max(0, mix - rampStep)
      }
      this.stretchMix = mix
      if (sounding) {
        if (gain < 1) {
          gain += rampStep
          if (gain > 1) gain = 1
        }
      } else if (gain > 0) {
        gain -= rampStep
        if (gain < 0) gain = 0
      }
      this.gain = gain

      let l = 0
      let r = 0
      if (gain > 0) {
        const pos = this.pos
        if (mix < 1) {
          let i1 = Math.floor(pos)
          if (i1 > last) i1 = last
          const f = pos - i1
          if (f === 0) {
            l = left[i1]
            r = right[i1]
          } else {
            const i0 = i1 > 0 ? i1 - 1 : 0
            const i2 = i1 < last ? i1 + 1 : last
            const i3 = i2 < last ? i2 + 1 : last
            l = cubic(left[i0], left[i1], left[i2], left[i3], f)
            r = cubic(right[i0], right[i1], right[i2], right[i3], f)
          }
        }
        if (mix > 0) {
          // Key lock holds the pitch at the track's own; without it the pitch follows the rate.
          // Either way the key shift goes on top. The tempo is always the deck's.
          const speed = (this.keyLock ? this.ratio : step) * this.shiftRatio
          stretch.next(left, right, len, pos, step, speed)
          l = l * (1 - mix) + stretch.l * mix
          r = r * (1 - mix) + stretch.r * mix
        }
        l *= gain
        r *= gain
      }
      this.lastL = l
      this.lastR = r

      if (this.tailGain > 0) {
        l += this.tailL * this.tailGain
        r += this.tailR * this.tailGain
        this.tailGain -= rampStep
        if (this.tailGain < 0) this.tailGain = 0
      }
      outL[i] = l
      outR[i] = r

      if (step !== 0) {
        let next = this.pos + step
        if (this.looping && !this.scratching && this.pos < this.loopEnd && next >= this.loopEnd) {
          const over = next - this.loopEnd
          this.jump(this.loopStart + over)
          next = this.pos
        }
        if (next <= 0) {
          next = 0
          this.scratchPending = 0
        } else if (next >= len) {
          next = len
          this.scratchPending = 0
          if (!this.scratching) {
            this.ended = this.playing && this.pos < len
            this.playing = false
            this.cueHold = false
          }
        }
        this.pos = next
      }
    }
  }

  state(): Omit<DeckState, 'level'> {
    const loaded = this.left !== null
    const sr = loaded ? this.srcRate : 1
    return {
      loaded,
      ended: this.ended,
      playing: this.playing,
      positionSec: loaded ? this.pos / sr : 0,
      durationSec: loaded ? this.length / sr : 0,
      cueSec: loaded ? this.cue / sr : 0,
      rate: this.rate,
      scratching: this.scratching,
      looping: this.looping,
      loopStartSec: loaded ? this.loopStart / sr : 0,
      loopEndSec: loaded ? this.loopEnd / sr : 0,
      keyLock: this.keyLock,
      keyShift: this.keyShift
    }
  }

  /** Move instantly, cross-fading from what was just heard so there is no click. */
  private jump(position: number): void {
    this.ended = false
    // Two jumps before any audio is rendered: keep fading the first one's tail.
    if (this.lastL !== 0 || this.lastR !== 0 || this.tailGain === 0) {
      this.tailL = this.lastL
      this.tailR = this.lastR
      this.tailGain = this.lastL !== 0 || this.lastR !== 0 ? 1 : 0
    }
    this.lastL = 0
    this.lastR = 0
    this.gain = 0
    this.pos = Math.min(this.length, Math.max(0, position))
    this.stretch.reset(this.pos)
  }
}

/** Catmull-Rom interpolation between p1 and p2. */
function cubic(p0: number, p1: number, p2: number, p3: number, f: number): number {
  const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3
  const b = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3
  const c = -0.5 * p0 + 0.5 * p2
  return ((a * f + b) * f + c) * f + p1
}
