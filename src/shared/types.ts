import type { BuildRecipe } from './build'
import type { FxSetting } from './fx'
import type { MixerPositions } from './mixer'

/** A hot cue on a pad. Colour is "#rrggbb", or null for the pad's own colour (see palette.ts). */
export interface HotCue {
  sec: number
  color: string | null
  name: string
}

/** A memory cue: a marked place in the track, or a saved loop when it has an end. */
export interface MemoryCue {
  sec: number
  /** Where the saved loop ends, or null for a plain memory cue. */
  endSec: number | null
  name: string
}

export const AUDIO_EXTENSIONS: readonly string[] = ['mp3', 'flac', 'wav', 'm4a', 'aac']

export type DeckId = 0 | 1

export type EngineCommand =
  | { type: 'load'; deck: DeckId; channels: Float32Array[]; sampleRate: number; autoplay?: boolean }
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
  /**
   * Jump relative to the current position. Automatic corrections include the master's beat
   * length in this track's seconds, so an adjacent beat can be used at a loop or track edge.
   */
  | { type: 'shift'; deck: DeckId; seconds: number; syncBeatSec?: number }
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
  /**
   * Key lock (rekordbox's MASTER TEMPO): on, changing the rate changes the tempo but not
   * the pitch. Off, pitch follows the rate as on a turntable.
   */
  | { type: 'keyLock'; deck: DeckId; on: boolean }
  /**
   * Auto gain: a level for the track, applied with the trim, that brings it to the same
   * loudness as the others. 1 leaves it as it is. The trim knob keeps working on top.
   */
  | { type: 'autoGain'; deck: DeckId; gain: number }
  /** Moves the deck's key by whole semitones, -12 to 12, without changing the tempo. 0 = the track's own key. */
  | { type: 'keyShift'; deck: DeckId; semitones: number }
  /** Audition editor audio on one output pair, outside the recorded mix. Transfers the buffers. */
  | {
      type: 'preview'
      channels: Float32Array[]
      sampleRate: number
      headphones: boolean
      loop: boolean
      /** Repeat the source for the whole build and one dry beat before stopping or looping. */
      build?: { recipe: BuildRecipe; bpm: number }
    }
  | { type: 'previewStop' }
  /** Puts a sound into one of the 8 sampler slots (0-7), replacing what was there. */
  | { type: 'sampleLoad'; slot: number; channels: Float32Array[]; sampleRate: number }
  /** Empties a sampler slot. */
  | { type: 'sampleClear'; slot: number }
  /**
   * Plays a sampler slot from its start, straight to the master (and the headphones when
   * the sampler cue is on). Playing a slot that is already playing restarts it. With
   * `grid`, it starts on that deck's next beat (quantize). A pad hit less than
   * 30 ms before or after a beat plays immediately.
   */
  | {
      type: 'samplePlay'
      slot: number
      grid?: { deck: DeckId; firstBeatSec: number; beatSec: number }
    }
  | { type: 'sampleStop'; slot: number }
  /** The sampler's level into the master, 0 to 1. */
  | { type: 'samplerVolume'; level: number }

export interface DeckState {
  loaded: boolean
  /** Only normal playback reaching the last frame, never pause, preview or a seek. */
  ended?: boolean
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
  /** Key lock (master tempo) is on. */
  keyLock: boolean
  /** Semitones the key is moved by, -12 to 12. */
  keyShift: number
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
  /** Which of the 8 sampler slots are loaded and which are sounding. Sent when either changes. */
  | { type: 'sampler'; loaded: boolean[]; playing: boolean[] }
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
