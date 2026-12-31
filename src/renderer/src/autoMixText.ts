// What auto mix is doing, in a few words, for the top bar and Up next.
import type { AutoMixView } from './autoMix'

const clock = (seconds: number): string => {
  const t = Math.ceil(seconds)
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

/** `seconds` until the next blend, or until this one ends. `queued` is false with an empty list. */
export function autoMixText(view: AutoMixView, seconds: number | null, queued: boolean): string {
  const from = 'AB'[view.deck]
  const to = 'BA'[view.deck]
  const time = seconds === null ? '' : clock(seconds)
  switch (view.phase) {
    case 'off':
      return ''
    case 'starting':
      return 'Loading the first track'
    case 'paused':
      return `Paused. Press Play on ${from}`
    case 'yours':
      return 'You have the mix'
    case 'mixing': {
      const how = view.matched ? 'Mixing' : 'Fading'
      return `${how} ${from} to ${to}, ${time} left${view.on ? '' : ', then off'}`
    }
    case 'playing':
      if (!queued) return `Last track, on ${from}`
      if (!view.ready || time === '') return view.ready ? `Next on ${to}` : `Loading ${to}`
      return `${view.matched ? 'Mix' : 'Fade'} to ${to} in ${time}`
  }
}
