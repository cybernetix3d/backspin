import type { BuildRecipe } from './build'
import type { FxSetting } from './fx'
import type { MixerPositions } from './mixer'

/** A hot cue on a pad. Colour is "#rrggbb", or null for the pad's own colour (see palette.ts). */
export interface HotCue {
  sec: number
  color: string | null
  name: string
}

export const AUDIO_EXTENSIONS: readonly string[] = ['mp3', 'flac', 'wav', 'm4a', 'aac']

export type DeckId = 0 | 1

export type EngineCommand =
  | { type: 'load'; deck: DeckId; channels: Float32Array[]; sampleRate: number }
  | { type: 'eject'; deck: DeckId }
  | { type: 'play'; deck: DeckId }
  | { type: 'pause'; deck: DeckId }
  | { type: 'cueDown'; deck: DeckId }
  | { type: 'cueUp'; deck: DeckId }
  /** 1 = normal speed */
  | { type: 'setRate'; deck: DeckId; rate: number }
  /** Added to rate while nudging; 0 = none */
  | { type: 'nudge'; deck: DeckId; bend: number }
  | { type: 'scratchStart'; deck: DeckId }
  /** Signed seconds of audio to move by */
  | { type: 'scratchMove'; deck: DeckId; seconds: number }
  | { type: 'scratchEnd'; deck: DeckId }
  | { type: 'seek'; deck: DeckId; seconds: number }
  /** Jump by this much from wherever the deck is now, so nothing is lost to messaging delay. */
  | { type: 'shift'; deck: DeckId; seconds: number }
  /**
   * Jump to a hot cue and play from it. With `gate`, a stopped deck plays only until
   * `cueUp`, then goes back to the hot cue (rekordbox's "Gate when paused").
   * With `grid`, a playing deck keeps its place in the beat (quantize).
   */
  | {
      type: 'hotCue'
      deck: DeckId
      seconds: number
      gate?: boolean
      grid?: { firstBeatSec: number; beatSec: number }
    }
  /** Moves a stopped deck and its cue point here, as a CDJ does with a track's first memory cue. */
  | { type: 'setCue'; deck: DeckId; seconds: number }
  | { type: 'loop'; deck: DeckId; startSec: number; endSec: number }
  | { type: 'loopOff'; deck: DeckId }
  | { type: 'fx'; deck: DeckId; fx: FxSetting }
  /** Run a build-up from `startSec` to the drop at `dropSec`, shaped by the recipe and following the track's beat grid. */
  | {
      type: 'build'
      deck: DeckId
      recipe: BuildRecipe
      startSec: number
      dropSec: number
      grid: { firstBeatSec: number; bpm: number }
    }
  /** Stop a build-up; `soft` fades the whole build away over one beat; otherwise it cuts in 2.5 ms. */
  | { type: 'buildOff'; deck: DeckId; soft: boolean }
  /** Every knob, fader and headphone button at once. */
  | { type: 'mixer'; positions: MixerPositions }

export interface DeckState {
  loaded: boolean
  playing: boolean
  positionSec: number
  durationSec: number
  cueSec: number
  rate: number
  scratching: boolean
  looping: boolean
  /** The current or most recent loop; both 0 if there is none. */
  loopStartSec: number
  loopEndSec: number
  /** Loudest sample since the last report, after trim, EQ and filter. 1 = full level. */
  level: number
}

export type EngineState = [DeckState, DeckState]

/** What the sound is coming out of right now. */
export interface OutputInfo {
  /** 'native' is the low-latency Windows path; 'web' is the built-in browser audio. */
  kind: 'native' | 'web'
  deviceName: string
  /** True when this is the DJ controller's own sound card. */
  controller: boolean
  /** True when the app has the device to itself (lowest latency). */
  exclusive: boolean
  channels: number
  sampleRate: number
  latencyMs: number
}

/** Messages from the page to the engine thread. */
export type EngineRequest =
  | {
      type: 'init'
      addon: string | null
      controllerName: string
      /** The output the person picked, by name, or null to follow the controller. */
      chosen: string | null
    }
  | { type: 'cmd'; cmd: EngineCommand }
  /** Start or stop handing over the master mix. */
  | { type: 'record'; on: boolean }
  /** The controller was plugged in or unplugged: re-check which sound card to use. */
  | { type: 'devicesChanged' }
  /** Send back the names of the sound outputs. */
  | { type: 'listOutputs' }
  /** Play through this output, by name, or null to follow the controller as before. */
  | { type: 'chooseOutput'; name: string | null }

/** Messages from the engine thread to the page. */
export type EngineEvent =
  | { type: 'state'; state: EngineState }
  | { type: 'output'; info: OutputInfo | null; reason: string }
  | { type: 'loadRefused'; deck: DeckId }
  /** The sound outputs there are, by name. */
  | { type: 'outputs'; names: string[] }
  /** A piece of the master mix, left and right interleaved. `last` comes once, after recording is stopped. */
  | { type: 'recorded'; samples: Float32Array; sampleRate: number; last: boolean }
  /** Times the sound card ran out of audio since the output opened. Sent when it changes. */
  | { type: 'dropouts'; count: number; lastCommand: string; msSinceCommand: number }
  /** Periodic health figures from the sound card feed, for the log. */
  | {
      type: 'health'
      framesPerSec: number
      lateWakes: number
      underruns: number
      worstLoopMs: number
    }
  | { type: 'fatal'; message: string }
