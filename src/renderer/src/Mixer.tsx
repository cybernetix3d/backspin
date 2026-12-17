// The FLX4's mixer section, drawn with its controls where they are on the
// hardware. The knobs and faders show what the hardware is doing, and can also be
// dragged with the mouse as a backup; the buttons can be clicked.
import { useRef } from 'react'
import { fromCentre } from '../../audio/core/curves'
import type { MixerEvent } from '../../controller/mixer'
import { meterStep } from '../../shared/meter'
import type { ChannelKnob, SharedKnob } from '../../shared/mixer'
import { beatsText, FX_BEATS, FX_KINDS, FX_NAMES } from '../../shared/fx'
import type { DeckId } from '../../shared/types'
import { dragClass, dragProps, type Drag } from './drag'
import * as text from './mixerValues'
import { Press } from './Press'
import type { Session } from './session'
import { HIGH, mixerSpread, WIDE } from './panelFit'
import { useBox } from './useBox'
import { useFrame } from './useFrame'

interface Pot {
  name: string
  label: string
  x: number
  y: number
  /** Where the coloured arc starts: the centre click, or fully left. */
  from: 'centre' | 'left'
  size?: number
  /** Where the value goes: under the pot, or this far to its side. */
  aside?: number
  value: (pos: number) => string
  /** Left out for the level knobs, which act inside the FLX4 where the app cannot reach. */
  drag?: Drag
}

const DECKS: DeckId[] = [0, 1]
const CHANNEL_X = [152, 268]
const CHANNEL_POTS: (Omit<Pot, 'name' | 'x'> & { knob: ChannelKnob })[] = [
  { knob: 'trim', label: 'TRIM', y: 34, from: 'centre', size: 1, value: text.trimText },
  { knob: 'high', label: 'HI', y: 90, from: 'centre', value: text.eqText },
  { knob: 'mid', label: 'MID', y: 146, from: 'centre', value: text.eqText },
  { knob: 'low', label: 'LOW', y: 202, from: 'centre', value: text.eqText },
  { knob: 'filter', label: 'CFX', y: 258, from: 'centre', value: text.filterText }
]
const SHARED_POTS: (Omit<Pot, 'name'> & { knob: SharedKnob })[] = [
  {
    knob: 'micLevel',
    label: 'MIC LEVEL',
    x: 41,
    y: 118,
    from: 'left',
    size: 1,
    value: text.levelText
  },
  {
    knob: 'fxDepth',
    label: 'LEVEL/DEPTH',
    x: 379,
    y: 320,
    from: 'left',
    size: 1,
    value: text.levelText
  },
  {
    knob: 'headphoneMix',
    label: 'PHONES MIX',
    x: 41,
    y: 258,
    from: 'centre',
    size: 1,
    value: text.headphoneMixText
  },
  {
    knob: 'headphoneLevel',
    label: 'PHONES LEVEL',
    x: 41,
    y: 332,
    from: 'left',
    size: 1,
    value: text.levelText
  },
  { knob: 'masterLevel', label: 'MASTER LEVEL', x: 379, y: 38, from: 'left', value: text.levelText }
]

const FADER_TOP = 326
const FADER_BOTTOM = 398
const CROSS_LEFT = 148
const CROSS_RIGHT = 272
const LIGHTS = 5
/** 300 degrees, from 7 o'clock round to 5 o'clock. */
const ARC = 'M -8.5 14.72 A 17 17 0 1 1 8.5 14.72'
/** Drawing units of mouse travel for a full turn of a knob. */
const POT_SPAN = 140
/** These act inside the FLX4, out of the app's reach, so the mouse cannot turn them. */
const HARDWARE_ONLY: SharedKnob[] = ['masterLevel', 'headphoneLevel', 'micLevel']

function PotView({ name, label, x, y, size = 1.18, aside, drag }: Pot): React.JSX.Element {
  return (
    <g
      className={`pot${drag === undefined ? '' : ' ' + dragClass(drag.direction)}`}
      data-part={name}
      transform={`translate(${x} ${y})`}
      {...(drag === undefined ? {} : dragProps(drag))}
    >
      {drag === undefined ? null : (
        <title>{`${label}: drag up or down, double-click to reset`}</title>
      )}
      <text className="label" y={-25}>
        {label}
      </text>
      <g transform={`scale(${size})`}>
        <path className="ring" d={ARC} />
        <path className="turn" d={ARC} pathLength={100} />
        <circle className="knob" r={12.5} />
        <circle className="grip" r={11.2} pathLength={48} />
        <line className="pointer" y1={-12} y2={-4} />
      </g>
      <text className="value" x={aside ?? 0} y={aside === undefined ? 28 : 4} />
    </g>
  )
}

function CueButton({
  name,
  label,
  x,
  y,
  onDown
}: {
  name: string
  label: string
  x: number
  y: number
  onDown: () => void
}): React.JSX.Element {
  return (
    <Press label={label} className="cue-button" part={name} x={x} y={y} onDown={onDown}>
      <rect x={-22} y={-9} width={44} height={18} rx={4} />
      <text y={3.8}>CUE</text>
    </Press>
  )
}

export function Mixer({ session }: { session: Session }): React.JSX.Element {
  const { perf } = session
  const press = (ev: MixerEvent): void => session.mixer.press(ev)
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
  const root = useRef<SVGSVGElement>(null)
  const box = useBox(root, { w: WIDE, h: HIGH })
  const { across, down } = mixerSpread(box.w, box.h)
  const bottom = FADER_BOTTOM + down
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
    const pot = (name: string, pos: number, from: Pot['from'], value: string): void => {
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
      for (const { knob, from, value } of CHANNEL_POTS) {
        pot(knob + deck, p.channels[deck][knob], from, value(p.channels[deck][knob]))
      }
      const fader = p.channels[deck].fader
      const y = bottom - (bottom - FADER_TOP) * fader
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
    for (const { knob, from, value } of SHARED_POTS) pot(knob, p[knob], from, value(p[knob]))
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
    const x = CROSS_LEFT + (CROSS_RIGHT - CROSS_LEFT) * p.crossfader
    slide('crossfader', p.crossfader, `translate(${x} 0)`, text.crossfaderText(p.crossfader))
  })

  return (
    <section className="mixer" aria-label="Mixer">
      <svg viewBox={`0 0 ${WIDE + across} ${HIGH + down}`} ref={root}>
        <line
          className="divider"
          x1={82 + across / 4}
          x2={82 + across / 4}
          y1={12}
          y2={404 + down}
        />
        <line
          className="divider"
          x1={338 + (across * 3) / 4}
          x2={338 + (across * 3) / 4}
          y1={12}
          y2={404 + down}
        />

        {SHARED_POTS.map((p) => (
          <PotView
            key={p.knob}
            {...p}
            x={p.x + (p.x > WIDE / 2 ? across : 0)}
            name={p.knob}
            drag={
              HARDWARE_ONLY.includes(p.knob)
                ? undefined
                : sharedDrag(p.knob, POT_SPAN, 'up', p.from === 'centre' ? 0.5 : undefined)
            }
          />
        ))}
        <CueButton
          name="cueMaster"
          label="Master in the headphones"
          x={379 + across}
          y={92}
          onDown={() => press({ type: 'phonesMaster', down: true })}
        />
        <Press
          label="Smart CFX"
          className="smart c-fx"
          part="smartCfx"
          x={41}
          y={190}
          onDown={() => perf.toggleSmartCfx()}
        >
          <circle r={15} />
          <text y={-1}>SMART</text>
          <text y={7}>CFX</text>
        </Press>
        <Press
          label="Smart Fader"
          className="smart c-sync"
          part="smartFader"
          x={41}
          y={398 + down}
          onDown={() => perf.toggleSmartFader()}
        >
          <circle r={15} />
          <text y={-1}>SMART</text>
          <text y={7}>FADER</text>
        </Press>

        <g transform={`translate(${across} 0)`}>
          <text className="heading c-fx" x={379} y={134}>
            BEAT FX
          </text>
          <Press
            label="Beat FX deck"
            className="fx-button c-fx"
            x={379}
            y={158}
            onDown={() => perf.fxCycleDecks()}
          >
            <rect x={-30} y={-10} width={60} height={20} rx={4} />
            <text className="value" data-part="fxDecks" y={4} />
          </Press>
          <text className="label" x={379} y={188}>
            FX SELECT
          </text>
          <Press
            label="Next effect"
            className="fx-button c-fx"
            x={379}
            y={204}
            onDown={() => perf.fxSelect(1)}
          >
            <rect x={-30} y={-10} width={60} height={20} rx={4} />
            <text className="value" data-part="fxKind" y={4} />
          </Press>
          <text className="label" x={379} y={234}>
            BEAT
          </text>
          <Press
            label="Fewer beats"
            className="fx-button c-fx"
            x={354}
            y={250}
            onDown={() => perf.fxBeats(-1)}
          >
            <rect x={-9} y={-10} width={18} height={20} rx={4} />
            <path d="M 3 -4 L -4 0 L 3 4 Z" />
          </Press>
          <text className="value" data-part="fxBeats" x={379} y={254} />
          <Press
            label="More beats"
            className="fx-button c-fx"
            x={404}
            y={250}
            onDown={() => perf.fxBeats(1)}
          >
            <rect x={-9} y={-10} width={18} height={20} rx={4} />
            <path d="M -3 -4 L 4 0 L -3 4 Z" />
          </Press>
          <Press
            label="Beat FX on or off. Tap to keep it on, hold for while held"
            className="smart c-fx"
            part="fxOn"
            x={379}
            y={382 + down}
            onDown={() => perf.fxPress(true)}
            onUp={() => perf.fxPress(false)}
          >
            <circle r={18} />
            <text y={3}>ON/OFF</text>
          </Press>
        </g>

        {DECKS.map((deck) => {
          const x = CHANNEL_X[deck]
          const inward = deck === 0 ? 1 : -1
          return (
            <g
              className={deck === 0 ? 'a' : 'b'}
              key={deck}
              transform={`translate(${across / 2} 0)`}
            >
              {CHANNEL_POTS.map((p) => (
                <PotView
                  key={p.knob}
                  {...p}
                  name={p.knob + deck}
                  x={x}
                  aside={-inward * 44}
                  drag={channelDrag(deck, p.knob, POT_SPAN, 0.5)}
                />
              ))}
              {Array.from({ length: LIGHTS }, (_, i) => (
                <rect
                  className={`light${i === LIGHTS - 1 ? ' top' : i === LIGHTS - 2 ? ' high' : ''}`}
                  data-part={`light${deck}${i}`}
                  key={i}
                  x={210 - inward * 9 - 4}
                  y={200 - i * 30}
                  width={8}
                  height={24}
                  rx={3}
                />
              ))}
              <CueButton
                name={`cue${deck}`}
                label={`Deck ${deck === 0 ? 'A' : 'B'} in the headphones`}
                x={x}
                y={303}
                onDown={() => press({ type: 'phones', deck, down: true })}
              />
              <text className="deck-letter" x={x - inward * 35} y={309}>
                {deck === 0 ? 'A' : 'B'}
              </text>
              <g
                className={`slider ${dragClass('up')}`}
                data-part={`fader${deck}`}
                {...dragProps(channelDrag(deck, 'fader', bottom - FADER_TOP))}
              >
                <title>{`Deck ${deck === 0 ? 'A' : 'B'} channel fader: drag up or down`}</title>
                <rect
                  className="hit"
                  x={x - 20}
                  y={FADER_TOP - 10}
                  width={40}
                  height={bottom - FADER_TOP + 20}
                />
                {Array.from({ length: 9 }, (_, i) => {
                  const y = FADER_TOP + ((bottom - FADER_TOP) * i) / 8
                  return <line className="tick" key={i} x1={x - 20} x2={x + 20} y1={y} y2={y} />
                })}
                <rect
                  className="slot"
                  x={x - 3}
                  y={FADER_TOP - 6}
                  width={6}
                  height={bottom - FADER_TOP + 12}
                  rx={3}
                />
                <g className="cap">
                  <rect x={x - 18} y={-7} width={36} height={14} rx={3} />
                  <line x1={x - 15} x2={x + 15} y1={0} y2={0} />
                </g>
                <text className="value" x={x + inward * 34} y={(FADER_TOP + bottom) / 2 + 4} />
              </g>
            </g>
          )
        })}

        <g
          className={`slider ${dragClass('right')}`}
          data-part="crossfader"
          transform={`translate(${across / 2} ${down})`}
          {...dragProps(sharedDrag('crossfader', CROSS_RIGHT - CROSS_LEFT, 'right', 0.5))}
        >
          <title>Crossfader: drag left or right, double-click to centre</title>
          <rect
            className="hit"
            x={CROSS_LEFT - 12}
            y={410}
            width={CROSS_RIGHT - CROSS_LEFT + 24}
            height={34}
          />
          <line className="tick" x1={CROSS_LEFT} x2={CROSS_LEFT} y1={414} y2={440} />
          <line className="tick" x1={210} x2={210} y1={414} y2={440} />
          <line className="tick" x1={CROSS_RIGHT} x2={CROSS_RIGHT} y1={414} y2={440} />
          <rect
            className="slot"
            x={CROSS_LEFT - 6}
            y={424}
            width={CROSS_RIGHT - CROSS_LEFT + 12}
            height={6}
            rx={3}
          />
          <g className="cap">
            <rect x={-7} y={412} width={14} height={30} rx={3} />
            <line x1={0} x2={0} y1={415} y2={439} />
          </g>
          <text className="value" x={318} y={431} />
        </g>
      </svg>
    </section>
  )
}
