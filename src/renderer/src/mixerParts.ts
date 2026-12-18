// What the full mixer and the small one share: what each knob says, dragging them with the
// mouse, and keeping whatever parts are drawn (marked with data-part) showing the hardware.
import { useRef, type RefObject } from 'react'
import { fromCentre } from '../../audio/core/curves'
import { beatsText, FX_BEATS, FX_KINDS, FX_NAMES } from '../../shared/fx'
import { meterStep } from '../../shared/meter'
import type { ChannelKnob, SharedKnob } from '../../shared/mixer'
import type { DeckId } from '../../shared/types'
import type { Drag } from './drag'
import * as text from './mixerValues'
import type { Session } from './session'
import { useFrame } from './useFrame'

/** Where a knob's coloured arc starts: the centre click, or fully left. */
export type ArcFrom = 'centre' | 'left'

interface Knob<K> {
  knob: K
  from: ArcFrom
  value: (pos: number) => string
}

const DECKS: DeckId[] = [0, 1]
export const CHANNEL_KNOBS: Knob<ChannelKnob>[] = [
  { knob: 'trim', from: 'centre', value: text.trimText },
  { knob: 'high', from: 'centre', value: text.eqText },
  { knob: 'mid', from: 'centre', value: text.eqText },
  { knob: 'low', from: 'centre', value: text.eqText },
  { knob: 'filter', from: 'centre', value: text.filterText }
]
export const SHARED_KNOBS: Knob<SharedKnob>[] = [
  { knob: 'micLevel', from: 'left', value: text.levelText },
  { knob: 'fxDepth', from: 'left', value: text.levelText },
  { knob: 'headphoneMix', from: 'centre', value: text.headphoneMixText },
  { knob: 'headphoneLevel', from: 'left', value: text.levelText },
  { knob: 'masterLevel', from: 'left', value: text.levelText }
]
export const LIGHTS = 5
/** 300 degrees, from 7 o'clock round to 5 o'clock. */
export const ARC = 'M -8.5 14.72 A 17 17 0 1 1 8.5 14.72'

/** Mouse drags for the mixer's controls. */
export function mixerDrags(session: Session): {
  channelDrag: (deck: DeckId, knob: ChannelKnob, span: number, reset?: number) => Drag
  sharedDrag: (knob: SharedKnob, span: number, direction: Drag['direction'], reset?: number) => Drag
} {
  // A drag counts as the hardware moving: the controller's next move takes over again.
  const channelDrag = (deck: DeckId, knob: ChannelKnob, span: number, reset?: number): Drag => ({
    value: () => session.mixer.positions.channels[deck][knob],
    change: (value) => session.mixer.handle({ type: 'knob', deck, knob, value }),
    direction: 'up',
    span,
    reset
  })
  const sharedDrag = (
    knob: SharedKnob,
    span: number,
    direction: Drag['direction'],
    reset?: number
  ): Drag => ({
    value: () => session.mixer.positions[knob],
    change: (value) => session.mixer.handle({ type: 'sharedKnob', knob, value }),
    direction,
    span,
    reset
  })
  return { channelDrag, sharedDrag }
}

/** Where the channel faders and the crossfader run, in drawing units. */
export interface FaderTrack {
  top: number
  bottom: number
  left: number
  right: number
}

/** Keeps the drawn parts inside `root` showing the mixer. A part that is not drawn is skipped. */
export function useMixerParts(
  session: Session,
  root: RefObject<SVGSVGElement | null>,
  { top, bottom, left, right }: FaderTrack
): void {
  const { perf } = session
  const meter = useRef([0, 0])
  const last = useRef({ at: 0, shown: new Map<string, string>() })

  // Knobs and levels change every frame, so they are written straight to the page.
  useFrame((now) => {
    const page = root.current
    if (page === null) return
    const { shown } = last.current
    const elapsed = Math.min(0.2, (now - last.current.at) / 1000)
    last.current.at = now
    const put = (name: string, value: string, write: (el: Element) => void): void => {
      if (shown.get(name) === value) return
      const el = page.querySelector(`[data-part="${name}"]`)
      if (el === null) return
      shown.set(name, value)
      write(el)
    }
    const write = (el: Element, value: string, sure: boolean): void => {
      const label = el.querySelector('.value')
      if (label !== null) label.textContent = value
      el.classList.toggle('unsure', !sure)
      el.classList.toggle('killed', value === 'Kill' || value === '-∞')
    }
    const pot = (name: string, pos: number, from: ArcFrom, value: string): void => {
      const sure = session.mixer.isSure(name)
      put(name, `${pos} ${sure}`, (el) => {
        const centred = from === 'centre' && fromCentre(pos) === 0
        const at = (centred ? 0.5 : pos) * 100
        const start = from === 'centre' ? Math.min(50, at) : 0
        const length = from === 'centre' ? Math.abs(at - 50) : at
        el.querySelector('.pointer')?.setAttribute('transform', `rotate(${at * 3 - 150})`)
        el.querySelector('.turn')?.setAttribute('stroke-dasharray', `0 ${start} ${length} 200`)
        write(el, value, sure)
      })
    }
    const slide = (name: string, pos: number, move: string, value: string): void => {
      const sure = session.mixer.isSure(name)
      put(name, `${pos} ${sure} ${move}`, (el) => {
        el.querySelector('.cap')?.setAttribute('transform', move)
        write(el, value, sure)
      })
    }
    const button = (name: string, on: boolean): void =>
      put(name, String(on), (el) => el.classList.toggle('on', on))

    const p = session.mixer.positions
    for (const deck of DECKS) {
      for (const { knob, from, value } of CHANNEL_KNOBS) {
        pot(knob + deck, p.channels[deck][knob], from, value(p.channels[deck][knob]))
      }
      const fader = p.channels[deck].fader
      const y = bottom - (bottom - top) * fader
      slide(`fader${deck}`, fader, `translate(0 ${y})`, text.faderText(fader))
      button(`cue${deck}`, p.cue[deck])
      meter.current[deck] = meterStep(
        meter.current[deck],
        session.engine.state[deck].level,
        elapsed
      )
      const lit = Math.ceil(meter.current[deck] * LIGHTS - 0.05)
      for (let i = 0; i < LIGHTS; i++) {
        put(`light${deck}${i}`, String(i < lit), (el) => el.classList.toggle('on', i < lit))
      }
    }
    for (const { knob, from, value } of SHARED_KNOBS) pot(knob, p[knob], from, value(p[knob]))
    button('cueMaster', p.cueMaster)
    button('smartCfx', perf.smartCfx)
    button('smartFader', perf.smartFader)
    button('fxOn', perf.fx.on)
    const label = (name: string, value: string): void =>
      put(name, value, (el) => (el.textContent = value))
    const [a, b] = perf.fx.decks
    label('fxDecks', a && b ? 'A & B' : a ? 'A' : b ? 'B' : 'None')
    label('fxKind', FX_NAMES[FX_KINDS[perf.fx.kind]])
    label('fxBeats', beatsText(FX_BEATS[perf.fx.beats]))
    const x = left + (right - left) * p.crossfader
    slide('crossfader', p.crossfader, `translate(${x} 0)`, text.crossfaderText(p.crossfader))
  })
}
