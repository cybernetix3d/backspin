// Works out how auto mix goes from one track to the next: where it starts, where the next
// track starts, and how long the blend is.
import { barStart, beatRatio, BEATS_PER_BAR, BEATS_PER_PHRASE, type BeatGrid } from './beatgrid'
import type { MixPoints } from './mixCues'

export interface MixTrack {
  /** Null when no steady beat was found. */
  grid: BeatGrid | null
  durationSec: number
  points: MixPoints
}

export interface MixPlan {
  /** Beat matched, or a plain fade with each track at its own tempo. */
  matched: boolean
  /** Where in the playing track the blend starts, in seconds. */
  outAt: number
  /** Where in the next track it starts from. */
  inAt: number
  /** How far the next track moves for each second of the playing one. */
  slope: number
  /** One of the playing track's beats, in the next track's seconds. 0 when not matched. */
  beatSec: number
  /** How long the blend takes, in real seconds. */
  seconds: number
}

/** The furthest a track's tempo is moved to match. The queue's suggestions stop here too. */
export const MAX_STRETCH = 0.1
/** A plain fade, for tracks whose beats cannot be matched. */
export const FADE_SEC = 8
const SHORTEST_FADE_SEC = 0.25
const FEWEST_BEATS = 2 * BEATS_PER_BAR

/** `rate` is the playing track's speed and `now` where it is, in its own seconds. */
export function planMix(from: MixTrack, to: MixTrack, rate: number, now: number): MixPlan {
  return beatMix(from, to, rate, now) ?? fade(from, to, rate, now)
}

function beatMix(from: MixTrack, to: MixTrack, rate: number, now: number): MixPlan | null {
  const { grid: a, points: leaving } = from
  const { grid: b, points: coming } = to
  if (a === null || b === null || !(rate > 0)) return null
  const bpm = a.bpm * rate
  const ratio = beatRatio(b.bpm, bpm)
  if (Math.abs((bpm * ratio) / b.bpm - 1) > MAX_STRETCH + 1e-9) return null

  // Everything below counts in the playing track's beats.
  const beat = 60 / a.bpm
  const beatSec = (ratio * 60) / b.bpm
  const room = Math.min(coming.fullyIn, (coming.in + to.durationSec) / 2) - coming.in
  // The first hit is not always on a phrase line. Starting as far from the playing track's line
  // as the hit is from its own puts the lines of both tracks together.
  const line = barStart(a) + ((coming.in - barStart(b)) / beatSec) * beat
  for (const step of [BEATS_PER_PHRASE, BEATS_PER_BAR]) {
    const length = step * beat
    const wanted = Math.round((leaving.out - line) / length)
    const soonest = Math.ceil((now - line) / length)
    // The nearest line to the cue, or the one before it when that leaves too little room.
    for (const n of [Math.max(wanted, soonest), wanted - 1]) {
      if (n < soonest) continue
      const outAt = line + n * length
      const most = Math.min(room / beatSec, (leaving.fullyOut - outAt) / beat)
      const beats = Math.floor((most + 0.05) / BEATS_PER_BAR) * BEATS_PER_BAR
      if (beats < Math.max(step, FEWEST_BEATS)) continue
      return {
        matched: true,
        outAt,
        inAt: coming.in,
        slope: beatSec / beat,
        beatSec,
        seconds: (beats * 60) / bpm
      }
    }
  }
  return null
}

function fade(from: MixTrack, to: MixTrack, rate: number, now: number): MixPlan {
  const speed = rate > 0 ? rate : 1
  const { fullyOut } = from.points
  const end = now < fullyOut - SHORTEST_FADE_SEC * speed ? fullyOut : from.durationSec
  const seconds = Math.max(
    SHORTEST_FADE_SEC,
    Math.min(FADE_SEC, (to.durationSec - to.points.in) / 4, (end - now) / speed)
  )
  return {
    matched: false,
    outAt: Math.max(now, end - seconds * speed),
    inAt: to.points.in,
    slope: 1 / speed,
    beatSec: 0,
    seconds
  }
}
