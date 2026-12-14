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

export interface DeckState {
  loaded: boolean
  playing: boolean
  positionSec: number
  durationSec: number
  cueSec: number
  rate: number
  scratching: boolean
}

export type EngineState = [DeckState, DeckState]
