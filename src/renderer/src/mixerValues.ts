// What to write under each on-screen control.
import { eqGain, faderGain, fromCentre, trimGain } from '../../audio/core/curves'

function decibels(gain: number, silent: string): string {
  if (gain <= 0.001) return silent
  const db = 20 * Math.log10(gain)
  const text = Math.abs(db).toFixed(1)
  return text === '0.0' ? '0 dB' : `${db > 0 ? '+' : '-'}${text} dB`
}
const percent = (v: number): string => `${Math.round(v * 100)}%`

export const trimText = (pos: number): string => decibels(trimGain(pos), '-∞')
export const eqText = (pos: number): string => decibels(eqGain(pos), 'Kill')
export const levelText = percent
export const faderText = (pos: number): string => (faderGain(pos) === 0 ? 'Off' : percent(pos))

export function filterText(pos: number): string {
  const d = fromCentre(pos)
  return d === 0 ? 'Off' : `${d < 0 ? 'Low' : 'Hi'} ${percent(Math.abs(d))}`
}

export function crossfaderText(pos: number): string {
  const d = fromCentre(pos)
  return d === 0 ? 'Centre' : `${d < 0 ? 'A' : 'B'} ${percent(Math.abs(d))}`
}

export function headphoneMixText(pos: number): string {
  if (pos < 0.005) return 'Cue'
  if (pos > 0.995) return 'Master'
  return `${percent(1 - pos)} cue`
}

/** Pitch as the decks show it: +1.2%, -0.4%, or ±0.0% at the track's own tempo. */
export function pitchText(rate: number): string {
  const percent = (rate - 1) * 100
  const sign = percent > 0.004 ? '+' : percent < -0.004 ? '-' : '±'
  return `${sign}${Math.abs(percent).toFixed(1)}%`
}
