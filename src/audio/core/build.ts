import { laneAt, type BuildRecipe } from '../../shared/build'
import type { EngineCommand } from '../../shared/types'
import { CUT_SEC, Echo, Reverb } from './effects'

type BuildCommand = Extract<EngineCommand, { type: 'build' }>
type Schedule = Omit<BuildCommand, 'type' | 'deck'>

/** How much of the deck's past sound is kept for a roll to loop. */
const HISTORY_SEC = 4
const DEFAULT_BPM = 120
/** A grid line this close (as a share of the roll) counts as reached, so rounding never loses a beat. */
const NEAR = 1e-6
/** How fast the deck may move through a block and still be playing, not jumping. */
const FASTEST = 4
const SLOWEST = 0.25
/** How quickly the riser's hiss goes when the deck stops, and comes back when it plays. */
const HISS_FADE_SEC = 0.02

/** A state-variable filter for one side. Tune it once a block; it stays smooth when retuned. */
class Filter {
  high = 0
  band = 0
  private s1 = 0
  private s2 = 0
  private a1 = 1
  private a2 = 0
  private a3 = 0
  private k = 1

  tune(hz: number, rate: number, q: number): void {
    const g = Math.tan((Math.PI * Math.min(hz, rate * 0.45)) / rate)
    this.k = 1 / q
    this.a1 = 1 / (1 + g * (g + this.k))
    this.a2 = g * this.a1
    this.a3 = g * this.a2
  }

  step(x: number): void {
    const v3 = x - this.s2
    const v1 = this.a1 * this.s1 + this.a2 * v3
    const v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3
    this.s1 = 2 * v1 - this.s1
    this.s2 = 2 * v2 - this.s2
    this.band = this.k * v1
    this.high = x - this.k * v1 - v2
  }

  forget(): void {
    this.s1 = 0
    this.s2 = 0
  }
}

/** A captured stretch of the deck's sound, played round and round in time with the grid. */
class Loop {
  readonly l: Float32Array
  readonly r: Float32Array
  length = 0
  /** The grid line the stretch ends on, and its length, in track seconds. */
  gridSec = 0
  spanSec = 1

  constructor(size: number) {
    this.l = new Float32Array(size)
    this.r = new Float32Array(size)
  }

  /** The sound of one side at track position `sec`. */
  read(side: Float32Array, sec: number): number {
    const turns = (sec - this.gridSec) / this.spanSec
    const at = (turns - Math.floor(turns)) * this.length
    const i = at < this.length ? Math.floor(at) : 0
    const j = i + 1 < this.length ? i + 1 : 0
    return side[i] + (side[j] - side[i]) * (at - i)
  }
}

/**
 * One deck's build-up: effects that rise towards the drop and cut dead on it.
 * Everything is timed from the deck's position in the track, never from the clock.
 */
export class DeckBuild {
  private recipe: BuildRecipe | null = null
  private startSec = 0
  private dropSec = 0
  private firstBeatSec = 0
  private bpm = DEFAULT_BPM
  /** How the build is going away: cut in 2.5 ms (the drop, or a hard off), or soft over a beat. */
  private stopping: 'cut' | 'soft' | null = null
  private cutDone = 0
  private cutFrom = 1
  private softGain = 1
  /** Whether the build has made sound since it last waited. */
  private sounding = false
  /** The build that is set, and one to set once the build being heard has faded out. */
  private current: Schedule | null = null
  private pending: Schedule | null = null
  /** How far through the build the last block was, kept while fading out after a jump. */
  private progress = 0
  /** How fast the deck was last seen playing, for the echo's time. */
  private speed = 1
  private hissGain = 0

  private echo: Echo
  private reverb: Reverb
  private readonly highL = new Filter()
  private readonly highR = new Filter()
  private readonly noiseL = new Filter()
  private readonly noiseR = new Filter()
  private seed = 0x2545f491

  private dryL = new Float32Array(1024)
  private dryR = new Float32Array(1024)
  /** The deck's recent sound and the track position of each sample, for rolls. */
  private pastL = new Float32Array(1)
  private pastR = new Float32Array(1)
  private pastSec = new Float64Array(1)
  private pastAt = 0
  private loops: Loop[] = []
  private rollBeats = 0
  private waitForHistory = false
  /** Which loop plays (-1 is the deck's own sound), and what it is fading in from. */
  private rollNow = -1
  private rollWas = -1
  private rollMix = 1

  constructor(private rate: number) {
    this.echo = new Echo(rate)
    this.reverb = new Reverb(rate)
    this.setRate(rate)
  }

  setRate(rate: number): void {
    // Nothing to do if already set up at this rate (the constructor arrives with the rate in place and must still build everything).
    if (rate === this.rate && this.loops.length > 0) return
    this.rate = rate
    this.echo.setRate(rate)
    this.reverb.setRate(rate)
    const size = Math.ceil(rate * HISTORY_SEC)
    this.pastL = new Float32Array(size)
    this.pastR = new Float32Array(size)
    this.pastSec = new Float64Array(size).fill(NaN)
    this.pastAt = 0
    this.loops = [new Loop(size), new Loop(size)]
    this.forget()
  }

  /** A build is set and the drop has not been reached. */
  get active(): boolean {
    return this.recipe !== null && this.stopping === null
  }

  /** Sets a build, replacing any already set. One being heard fades out first, in 2.5 ms. */
  start(cmd: BuildCommand): void {
    if (this.recipe !== null && this.sounding) {
      this.pending = cmd
      if (this.stopping !== 'cut') this.cut()
    } else this.set(cmd)
  }

  /** Editor auditions have no preceding track. Never capture a previous audition in a roll. */
  preview(cmd: Schedule): void {
    this.set(cmd)
    this.pastAt = 0
    this.pastSec[this.pastSec.length - 1] = NaN
    this.waitForHistory = true
  }

  private set(cmd: Schedule): void {
    this.forget()
    this.stopping = null
    this.pending = null
    this.current = cmd
    const { startSec, dropSec, grid } = cmd
    if (!Number.isFinite(startSec) || !Number.isFinite(dropSec)) {
      this.recipe = null
      return
    }
    this.recipe = cmd.recipe
    this.startSec = startSec
    this.dropSec = dropSec
    this.firstBeatSec = Number.isFinite(grid.firstBeatSec) ? grid.firstBeatSec : 0
    this.bpm = grid.bpm > 0 ? grid.bpm : DEFAULT_BPM
  }

  /** `soft` backs away over a beat; otherwise the build goes silent at once. */
  off(soft: boolean): void {
    this.pending = null
    if (!this.recipe || this.stopping === 'cut') return
    if (!this.sounding) {
      this.recipe = null
      this.stopping = null
      return
    }
    if (!soft) this.cut()
    else if (this.stopping === null) {
      this.stopping = 'soft'
      this.softGain = 1
    }
  }

  /** `fromSec` and `toSec` are the deck's track position before and after the block. True in the block that plays into the drop. */
  run(l: Float32Array, r: Float32Array, fromSec: number, toSec: number): boolean {
    const n = Math.min(l.length, r.length)
    if (n === 0 || !Number.isFinite(fromSec) || !Number.isFinite(toSec)) return false
    if (toSec > fromSec) this.remember(l, r, n, fromSec, toSec)
    const recipe = this.recipe
    if (!recipe) return false
    const { rate } = this
    const span = toSec - fromSec
    const speed = (Math.abs(span) * rate) / n
    // Moved like playing: not still, and not a jump or a loop going round.
    const playing = speed > 0 && speed <= FASTEST
    if (playing) this.speed = Math.max(SLOWEST, speed)
    const reach = Math.max(fromSec, toSec)
    if (!this.sounding && (reach < this.startSec || reach >= this.dropSec)) {
      // Not heard yet. Before the start it waits; past the drop (a jump) it is over, silently.
      if (this.stopping !== null || reach >= this.dropSec) {
        this.recipe = null
        this.stopping = null
      }
      return false
    }
    if (reach < this.startSec && this.stopping !== 'cut') {
      // Jumped back before the start while heard: fade out in 2.5 ms, then wait for the start again.
      if (this.stopping === null) this.pending = this.current
      this.cut()
    }

    let dropAt = -1
    if (this.stopping !== 'cut' && reach >= this.dropSec) {
      for (let i = 0; i < n; i++) {
        if (fromSec + (span * i) / n >= this.dropSec) {
          dropAt = i
          break
        }
      }
    }
    // Only a drop played into is reported, so a jump past it leaves the deck's own effects alone.
    const playedInto = playing && span > 0 && fromSec < this.dropSec

    if (this.dryL.length < n) {
      this.dryL = new Float32Array(n)
      this.dryR = new Float32Array(n)
    }
    const { dryL, dryR } = this
    for (let i = 0; i < n; i++) {
      dryL[i] = l[i]
      dryR[i] = r[i]
    }

    const lanes = recipe.lanes
    const length = Math.max(1e-6, this.dropSec - this.startSec)
    // While cutting, the build sounds as it last did, wherever the deck has jumped to.
    if (this.stopping !== 'cut') this.progress = (fromSec + span / 2 - this.startSec) / length
    const progress = this.progress
    if (lanes.roll) {
      const step = 1 / Math.ceil(rate * CUT_SEC)
      for (let i = 0; i < n; i++) {
        const sec = fromSec + (span * i) / n
        const beats = laneAt('roll', lanes.roll, (sec - this.startSec) / length)
        if (this.waitForHistory && beats > 0) {
          if (sec < (beats * 60) / this.bpm) continue
          this.waitForHistory = false
        }
        if (beats !== this.rollBeats) this.rollTo(beats, sec)
        if (this.rollNow < 0 && this.rollMix >= 1) continue
        const wasL = this.heard(this.rollWas, 0, sec, dryL[i])
        const wasR = this.heard(this.rollWas, 1, sec, dryR[i])
        l[i] = wasL + (this.heard(this.rollNow, 0, sec, dryL[i]) - wasL) * this.rollMix
        r[i] = wasR + (this.heard(this.rollNow, 1, sec, dryR[i]) - wasR) * this.rollMix
        this.rollMix = Math.min(1, this.rollMix + step)
      }
    }
    if (lanes.highpass) {
      const hz = 20 * Math.pow(100, laneAt('highpass', lanes.highpass, progress))
      this.highL.tune(hz, rate, Math.SQRT1_2)
      this.highR.tune(hz, rate, Math.SQRT1_2)
      for (let i = 0; i < n; i++) {
        this.highL.step(l[i])
        this.highR.step(r[i])
        l[i] = this.highL.high
        r[i] = this.highR.high
      }
    }
    const beatSec = 60 / this.bpm / this.speed
    if (lanes.echo) {
      const beats = laneAt('echoBeats', lanes.echoBeats, progress)
      this.echo.run(
        l,
        r,
        true,
        (beats > 0 ? beats : 1) * beatSec,
        laneAt('echo', lanes.echo, progress)
      )
    }
    if (lanes.reverb) this.reverb.run(l, r, true, laneAt('reverb', lanes.reverb, progress))
    if (lanes.noise) {
      const level = laneAt('noise', lanes.noise, progress)
      const hz = 1000 * Math.pow(8, laneAt('noisePitch', lanes.noisePitch, progress))
      this.noiseL.tune(hz, rate, 1)
      this.noiseR.tune(hz, rate, 1)
      // A still deck is silent, so the hiss goes too, and comes back when it plays.
      const fade = 1 / (rate * HISS_FADE_SEC)
      const target = span === 0 ? 0 : 1
      for (let i = 0; i < n; i++) {
        this.hissGain += Math.max(-fade, Math.min(fade, target - this.hissGain))
        this.noiseL.step(this.hiss())
        this.noiseR.step(this.hiss())
        l[i] += this.noiseL.band * level * this.hissGain
        r[i] += this.noiseR.band * level * this.hissGain
      }
    }

    // How much of the build is heard, sample by sample: it starts on its first sample, cuts on the drop's.
    const cut = Math.ceil(rate * CUT_SEC)
    // A soft off takes a beat of the track, or a beat of real time when the deck is still.
    const softStep = (span === 0 ? 1 / rate : Math.abs(span) / n) / (60 / this.bpm)
    let fired = false
    for (let i = 0; i < n; i++) {
      if (i === dropAt) {
        fired = this.stopping === null && playedInto
        this.cut()
      }
      let gain: number
      if (this.stopping === 'cut') {
        gain = this.cutFrom * Math.max(0, 1 - this.cutDone / cut)
        this.cutDone++
      } else {
        gain = fromSec + (span * i) / n >= this.startSec ? 1 : 0
        if (this.stopping === 'soft') {
          gain *= this.softGain
          this.softGain = Math.max(0, this.softGain - softStep)
        }
      }
      if (gain <= 0) {
        l[i] = dryL[i]
        r[i] = dryR[i]
      } else if (gain < 1) {
        l[i] = dryL[i] + (l[i] - dryL[i]) * gain
        r[i] = dryR[i] + (r[i] - dryR[i]) * gain
      }
    }

    const gone =
      this.stopping === 'cut' ? this.cutDone >= cut : this.stopping === 'soft' && this.softGain <= 0
    if (gone) {
      this.recipe = null
      this.stopping = null
      // A build asked for while this one was heard, or this one again after a jump back.
      if (this.pending !== null) this.set(this.pending)
      else this.forget()
    } else this.sounding = true
    return fired
  }

  private cut(): void {
    this.cutFrom = this.stopping === 'soft' ? this.softGain : 1
    this.cutDone = 0
    this.stopping = 'cut'
  }

  /** Clears everything the build holds, at once. */
  private forget(): void {
    this.echo.forget()
    this.reverb.forget()
    this.highL.forget()
    this.highR.forget()
    this.noiseL.forget()
    this.noiseR.forget()
    this.rollBeats = 0
    this.waitForHistory = false
    this.rollNow = -1
    this.rollWas = -1
    this.rollMix = 1
    this.softGain = 1
    this.cutDone = 0
    this.hissGain = 0
    this.sounding = false
  }

  private remember(
    l: Float32Array,
    r: Float32Array,
    n: number,
    fromSec: number,
    toSec: number
  ): void {
    const size = this.pastSec.length
    for (let i = 0; i < n; i++) {
      this.pastL[this.pastAt] = l[i]
      this.pastR[this.pastAt] = r[i]
      this.pastSec[this.pastAt] = fromSec + ((toSec - fromSec) * i) / n
      this.pastAt = (this.pastAt + 1) % size
    }
  }

  /** A new roll length: loop the last `beats` of the deck's sound, ending on the latest grid line of that length. */
  private rollTo(beats: number, sec: number): void {
    this.rollBeats = beats
    this.rollWas = this.rollNow
    this.rollNow = -1
    this.rollMix = 0
    if (beats <= 0) return
    const loop = this.loops[this.rollWas === 0 ? 1 : 0]
    const spanSec = (beats * 60) / this.bpm
    const gridSec =
      this.firstBeatSec + Math.floor((sec - this.firstBeatSec) / spanSec + NEAR) * spanSec
    const { pastSec } = this
    const size = pastSec.length
    let k = (this.pastAt - 1 + size) % size
    let seen = 0
    while (seen < size && pastSec[k] >= gridSec) {
      k = (k - 1 + size) % size
      seen++
    }
    const last = k
    let length = 0
    while (seen < size && pastSec[k] < gridSec && pastSec[k] >= gridSec - spanSec) {
      k = (k - 1 + size) % size
      seen++
      length++
    }
    if (length < 2) return
    for (let i = 0; i < length; i++) {
      const from = (last - length + 1 + i + size) % size
      loop.l[i] = this.pastL[from]
      loop.r[i] = this.pastR[from]
    }
    loop.length = length
    loop.gridSec = gridSec
    loop.spanSec = spanSec
    this.rollNow = this.loops.indexOf(loop)
  }

  /** What a roll source sounds like: a loop, or (for -1) the deck's own sound. */
  private heard(which: number, side: 0 | 1, sec: number, dry: number): number {
    if (which < 0) return dry
    const loop = this.loops[which]
    return loop.read(side === 0 ? loop.l : loop.r, sec)
  }

  /** White noise, -1 to 1. */
  private hiss(): number {
    let s = this.seed
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    this.seed = s
    return s / 2147483648
  }
}
