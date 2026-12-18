// The mixer as small as it can be read, between the slim decks: what each channel's knobs,
// fader and headphone button are set to, the crossfader, and which Beat FX is ready. The
// FLX4 has no screen, so this is where its effect is named. Everything here can be used with
// the mouse as well, as on the full mixer.
import { useRef } from 'react'
import type { ChannelKnob } from '../../shared/mixer'
import type { DeckId } from '../../shared/types'
import { dragClass, dragProps } from './drag'
import { ARC, CHANNEL_KNOBS, LIGHTS, mixerDrags, useMixerParts } from './mixerParts'
import { Press } from './Press'
import type { Session } from './session'

const W = 220
const H = 190
const DECKS: DeckId[] = [0, 1]
const LABELS: Record<ChannelKnob, string> = {
  trim: 'TRIM',
  high: 'HI',
  mid: 'MID',
  low: 'LOW',
  filter: 'CFX',
  fader: ''
}
const TRACK = { top: 12, bottom: 124, left: 76, right: 144 }
const CROSS_Y = 147

export function MiniMixer({ session }: { session: Session }): React.JSX.Element {
  const { perf } = session
  const root = useRef<SVGSVGElement>(null)
  useMixerParts(session, root, TRACK)
  const { channelDrag, sharedDrag } = mixerDrags(session)

  return (
    <section className="mixer mini-mixer" aria-label="Mixer">
      <svg viewBox={`0 0 ${W} ${H}`} ref={root}>
        {DECKS.map((deck) => {
          const name = deck === 0 ? 'A' : 'B'
          // Deck B is the mirror of deck A.
          const at = (x: number): number => (deck === 0 ? x : W - x)
          return (
            <g key={deck}>
              {CHANNEL_KNOBS.map(({ knob }, i) => (
                <g
                  key={knob}
                  className={`pot ${dragClass('up')}`}
                  data-part={knob + deck}
                  transform={`translate(${at(14)} ${14 + i * 26})`}
                  {...dragProps(channelDrag(deck, knob, 110, 0.5))}
                >
                  <title>{`Deck ${name} ${LABELS[knob]}: drag up or down, double-click to reset`}</title>
                  <rect className="hit" x={-14} y={-13} width={28} height={26} />
                  <g transform="scale(0.62)">
                    <path className="ring" d={ARC} />
                    <path className="turn" d={ARC} pathLength={100} />
                    <circle className="knob" r={12.5} />
                    <line className="pointer" y1={-12} y2={-3} />
                  </g>
                  <text className="label" x={deck === 0 ? 25 : -25} y={3.5}>
                    {LABELS[knob]}
                  </text>
                </g>
              ))}
              <g
                className={`slider ${dragClass('up')}`}
                data-part={`fader${deck}`}
                {...dragProps(channelDrag(deck, 'fader', TRACK.bottom - TRACK.top))}
              >
                <title>{`Deck ${name} channel fader: drag up or down`}</title>
                <rect
                  className="hit"
                  x={at(72) - 15}
                  y={TRACK.top - 8}
                  width={30}
                  height={TRACK.bottom - TRACK.top + 16}
                />
                <rect
                  className="slot"
                  x={at(72) - 2}
                  y={TRACK.top - 4}
                  width={4}
                  height={TRACK.bottom - TRACK.top + 8}
                  rx={2}
                />
                <g className="cap">
                  <rect x={at(72) - 12} y={-5} width={24} height={10} rx={2} />
                  <line x1={at(72) - 9} x2={at(72) + 9} y1={0} y2={0} />
                </g>
              </g>
              {Array.from({ length: LIGHTS }, (_, i) => (
                <rect
                  className={`light${i === LIGHTS - 1 ? ' top' : i === LIGHTS - 2 ? ' high' : ''}`}
                  data-part={`light${deck}${i}`}
                  key={i}
                  x={at(99) - 3}
                  y={106 - i * 24}
                  width={6}
                  height={20}
                  rx={2}
                />
              ))}
              <Press
                label={`Deck ${name} in the headphones`}
                className="cue-button"
                part={`cue${deck}`}
                x={at(28)}
                y={CROSS_Y}
                onDown={() => session.mixer.press({ type: 'phones', deck, down: true })}
              >
                <rect x={-24} y={-9} width={48} height={18} rx={4} />
                <text y={3.6}>CUE</text>
              </Press>
            </g>
          )
        })}

        <g
          className={`slider ${dragClass('right')}`}
          data-part="crossfader"
          {...dragProps(sharedDrag('crossfader', TRACK.right - TRACK.left, 'right', 0.5))}
        >
          <title>Crossfader: drag left or right, double-click to centre</title>
          <rect
            className="hit"
            x={TRACK.left - 10}
            y={CROSS_Y - 11}
            width={TRACK.right - TRACK.left + 20}
            height={22}
          />
          <line className="tick" x1={W / 2} x2={W / 2} y1={CROSS_Y - 9} y2={CROSS_Y + 9} />
          <rect
            className="slot"
            x={TRACK.left - 4}
            y={CROSS_Y - 2}
            width={TRACK.right - TRACK.left + 8}
            height={4}
            rx={2}
          />
          <g className="cap">
            <rect x={-5} y={CROSS_Y - 10} width={10} height={20} rx={2} />
            <line x1={0} x2={0} y1={CROSS_Y - 7} y2={CROSS_Y + 7} />
          </g>
        </g>

        <Press
          label="Beat FX on or off. Tap to keep it on, hold for while held. Choose it on the controller, or in Full decks"
          className="fx-line c-fx"
          part="fxOn"
          x={4}
          y={164}
          onDown={() => perf.fxPress(true)}
          onUp={() => perf.fxPress(false)}
        >
          <rect width={W - 8} height={22} rx={4} />
          <text className="start" x={10} y={15} data-part="fxKind" />
          <text x={(W - 8) / 2 + 14} y={15} data-part="fxBeats" />
          <text className="end" x={W - 18} y={15} data-part="fxDecks" />
        </Press>
      </svg>
    </section>
  )
}
