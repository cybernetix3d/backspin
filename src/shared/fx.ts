export type FxKind = 'echo' | 'reverb' | 'flanger' | 'trans'
export const FX_KINDS: readonly FxKind[] = ['echo', 'reverb', 'flanger', 'trans']
export const FX_NAMES: Record<FxKind, string> = { echo: 'Echo', reverb: 'Reverb', flanger: 'Flanger', trans: 'Trans' }
export const FX_BEATS: readonly number[] = [0.25, 0.5, 1, 2, 4]

export interface FxSetting {
  /** Null = no effect. Echo and reverb still ring out after they are turned off. */
  kind: FxKind | null
  /** Length of one repeat or sweep, in beats. */
  beats: number
  /** 0 to 1 */
  depth: number
  /** The track's own tempo and first beat, so effects follow the deck's speed. 0 = unknown. */
  bpm: number
  firstBeatSec: number
}

export const beatsText = (beats: number): string => (beats < 1 ? `1/${Math.round(1 / beats)}` : String(beats))
