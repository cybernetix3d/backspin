// Which tracks have really been played: heard through the master for at least half their
// length. Checking a track in the headphones, or skipping through it, does not count.
import { crossfaderGain } from '../../audio/core/curves'
import type { MixerPositions } from '../../shared/mixer'
import type { DeckId, EngineState } from '../../shared/types'

/** How much of a track has to be heard. */
export const PLAYED_SHARE = 0.5
/** Played marks older than this are not shown. */
export const PLAYED_SHOWN_MS = 12 * 60 * 60 * 1000
/** Below this the channel fader counts as down. */
const FADER_DOWN = 0.05
/** Below this the crossfader counts as cutting the deck. */
const CROSSFADER_CUT = 0.05
/** Each second of the track counts once, however often it is heard. */
const BUCKET_SEC = 1
/** A bigger move than this between two reports is a jump, not playing. */
const MAX_STEP_SEC = 1.5

/** What one deck is doing, as far as the master is concerned. */
export interface DeckHearing {
  path: string | null
  playing: boolean
  scratching: boolean
  positionSec: number
  durationSec: number
  /** Its channel fader is up and the crossfader does not cut it. */
  onMaster: boolean
}

/** True when the deck can be heard in the master. Headphone cueing has no part in it. */
export function onMaster(mixer: MixerPositions, deck: DeckId): boolean {
  return (
    mixer.channels[deck].fader > FADER_DOWN &&
    crossfaderGain(mixer.crossfader, deck) > CROSSFADER_CUT
  )
}

/** Both decks, from the engine's report, the mixer, and the files loaded. */
export function hearing(
  state: EngineState,
  mixer: MixerPositions,
  paths: readonly (string | null)[]
): DeckHearing[] {
  return ([0, 1] as DeckId[]).map((d) => ({
    path: paths[d] ?? null,
    playing: state[d].playing,
    scratching: state[d].scratching,
    positionSec: state[d].positionSec,
    durationSec: state[d].durationSec,
    onMaster: onMaster(mixer, d)
  }))
}

interface Heard {
  path: string | null
  seconds: Uint8Array
  count: number
  last: number | null
  done: boolean
}

const buckets = (durationSec: number): number =>
  Math.max(1, Math.ceil((durationSec > 0 ? durationSec : 0) / BUCKET_SEC))

const fresh = (path: string | null, durationSec: number): Heard => ({
  path,
  seconds: new Uint8Array(buckets(durationSec)),
  count: 0,
  last: null,
  done: false
})

/**
 * Feed it each report of the decks. Calls `played` once per load, when the track on a deck
 * has been heard through the master across at least half its length. Seconds heard twice,
 * as in a loop, count once.
 */
export class PlayedCounter {
  private decks: Heard[] = [fresh(null, 0), fresh(null, 0)]

  constructor(private readonly played: (path: string) => void) {}

  update(decks: readonly DeckHearing[]): void {
    decks.forEach((d, i) => this.updateDeck(i, d))
  }

  private updateDeck(i: number, d: DeckHearing): void {
    let h = this.decks[i]
    // Just after a load the engine can still report the last track's length for a moment.
    if (h.path !== d.path || h.seconds.length !== buckets(d.durationSec)) {
      h = this.decks[i] = fresh(d.path, d.durationSec)
    }
    if (h.done || d.path === null || !(d.durationSec > 0)) return
    if (!d.playing || d.scratching || !d.onMaster) {
      h.last = null
      return
    }
    const at = d.positionSec
    const step = h.last === null ? -1 : at - h.last
    const from = step >= 0 && step <= MAX_STEP_SEC && h.last !== null ? h.last : at
    const top = h.seconds.length - 1
    for (
      let b = Math.max(0, Math.floor(from / BUCKET_SEC));
      b <= Math.min(top, Math.floor(at / BUCKET_SEC));
      b++
    ) {
      if (h.seconds[b] === 0) {
        h.seconds[b] = 1
        h.count++
      }
    }
    h.last = at
    if (h.count >= Math.ceil(h.seconds.length * PLAYED_SHARE)) {
      h.done = true
      this.played(d.path)
    }
  }
}
