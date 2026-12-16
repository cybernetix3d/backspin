/** Where the controller's knobs and faders are: 0 = fully left or down, 1 = fully right or up. */
export interface ChannelPositions {
  trim: number
  high: number
  mid: number
  low: number
  filter: number
  fader: number
}
export type ChannelKnob = keyof ChannelPositions
export type SharedKnob = 'crossfader' | 'headphoneMix'

export interface MixerPositions {
  channels: [ChannelPositions, ChannelPositions]
  /** Which decks are sent to the headphones. */
  cue: [boolean, boolean]
  crossfader: number
  headphoneMix: number
}

export const CHANNEL_KNOBS: readonly ChannelKnob[] = ['trim', 'high', 'mid', 'low', 'filter', 'fader']

const channel = (fader: number): ChannelPositions => ({
  trim: 0.5,
  high: 0.5,
  mid: 0.5,
  low: 0.5,
  filter: 0.5,
  fader
})

/** Everything neutral. Faders up with the master in the headphones is the mixer "out of the way". */
export function neutralMixer(fader: 0 | 1): MixerPositions {
  return {
    channels: [channel(fader), channel(fader)],
    cue: [false, false],
    crossfader: 0.5,
    headphoneMix: fader === 1 ? 1 : 0.5
  }
}
