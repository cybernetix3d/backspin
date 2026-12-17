// One deck of the FLX4, drawn with its controls where they are on the hardware.
import { useRef, useState } from 'react'
import { JUMP_BEATS, LOOP_BEATS, PAD_FX, type PadMode } from '../../controller/performance'
import { beatsText, FX_NAMES } from '../../shared/fx'
import { buildName } from './buildText'
import type { DeckId } from '../../shared/types'
import { dragClass, dragProps } from './drag'
import { hotCueVar, MODE_VAR, tint } from './palette'
import { Press } from './Press'
import type { Session } from './session'
import { formatTime, livePosition, useFrame } from './useFrame'

const MODES: [PadMode, string][] = [
  ['hotcue', 'HOT CUE'],
  ['padfx', 'PAD FX'],
  ['beatjump', 'BEAT JUMP'],
  ['beatloop', 'BEAT LOOP'],
  ['build', 'BUILD']
]
/** Long hot cue names are cut to fit on a pad. */
const shorten = (name: string): string => (name.length > 8 ? `${name.slice(0, 7)}…` : name)
const PAD_X = 92
const PAD_STEP = 68
const PAD_W = 62
/** The mode buttons share the width of the four pad columns. */
const MODE_STEP = (3 * PAD_STEP + PAD_W + 4) / MODES.length
const MODE_W = MODE_STEP - 4
const JOG = { x: 206, y: 164 }
const TEMPO_TOP = 250
const TEMPO_BOTTOM = 404
/** The platter turns like a 33 1/3 rpm record. */
const SECONDS_PER_TURN = 1.8

export function DeckSurface({
  session,
  deck
}: {
  session: Session
  deck: DeckId
}): React.JSX.Element {
  const { perf } = session
  const platter = useRef<SVGGElement>(null)
  const cap = useRef<SVGGElement>(null)
  const [, redraw] = useState('')
  const drawn = useRef({ angle: -1, fader: -1 })

  useFrame((now) => {
    const s = session.engine.state[deck]
    const d = perf.decks[deck]
    const build = perf.builds.view(deck)
    const angle =
      Math.round(((livePosition(s, session.engine.stateAt, now) / SECONDS_PER_TURN) % 1) * 3600) /
      10
    if (angle !== drawn.current.angle) {
      drawn.current.angle = angle
      platter.current?.setAttribute('transform', `rotate(${angle})`)
    }
    const fader = d.fader01 ?? 0.5
    if (fader !== drawn.current.fader) {
      drawn.current.fader = fader
      cap.current?.setAttribute(
        'transform',
        `translate(390 ${TEMPO_TOP + (TEMPO_BOTTOM - TEMPO_TOP) * fader})`
      )
    }
    // Buttons change rarely: redraw them only when something they show is different.
    redraw(
      [
        s.loaded,
        s.playing,
        s.looping,
        s.scratching,
        perf.activeLoopPad(deck),
        d.synced,
        d.padMode,
        d.shift,
        d.loopIn,
        JSON.stringify(build.armed),
        build.building,
        d.fader01 === null,
        d.range,
        JSON.stringify(d.hotCues),
        [...d.heldPads].join(),
        [...d.pressedPads].join()
      ].join('|')
    )
  })

  const s = session.engine.state[deck]
  const d = perf.decks[deck]
  const loopPad = perf.activeLoopPad(deck)
  const build = perf.builds.view(deck)

  /**
   * What a pad shows. `look` is 'empty' (outline only), 'tint' (coloured surface), 'lit', or
   * 'armed' (blinking between the two).
   */
  const pad = (
    i: number
  ): {
    text: string
    on: boolean
    name: string
    look: 'empty' | 'tint' | 'lit' | 'armed'
    color: string
  } => {
    const color = `var(${MODE_VAR[d.padMode]})`
    if (d.padMode === 'hotcue') {
      const at = d.hotCues[i]
      const letter = 'ABCDEFGH'[i]
      return at === null
        ? {
            text: letter,
            on: false,
            name: `Set hot cue ${letter}`,
            look: 'empty',
            color: `var(${hotCueVar(i)})`
          }
        : {
            // A name from rekordbox if it has one, otherwise where it is.
            text: at.name === '' ? formatTime(at.sec) : shorten(at.name),
            on: true,
            name: `Hot cue ${letter}${at.name === '' ? '' : `, ${at.name},`} at ${formatTime(at.sec)}. Stopped, plays while held. Right-click to clear`,
            look: 'lit',
            color: at.color ?? `var(${hotCueVar(i)})`
          }
    }
    if (d.padMode === 'beatjump') {
      const n = JUMP_BEATS[i]
      return {
        text: n > 0 ? `+${n}` : String(n),
        on: false,
        name: `Jump ${n} beats`,
        look: 'tint',
        color
      }
    }
    if (d.padMode === 'beatloop') {
      const n = beatsText(LOOP_BEATS[i])
      const on = loopPad === i
      return { text: n, on, name: `Loop ${n} beats`, look: on ? 'lit' : 'tint', color }
    }
    if (d.padMode === 'build') {
      const text = buildName(i)
      const armed = build.armed?.pad === i
      // Waiting for its start it blinks, as on the FLX4; playing it is lit.
      const look = !armed ? 'tint' : build.building ? 'lit' : 'armed'
      return {
        text,
        on: armed && build.building,
        name: armed
          ? `${text} is armed for the next drop. Press again to cancel`
          : `${text}: arm a build into the next drop. Shift-click marks a drop here, or removes one`,
        look,
        color
      }
    }
    const fx = PAD_FX[i]
    const text = `${FX_NAMES[fx.kind]}${fx.kind === 'reverb' ? '' : ` ${beatsText(fx.beats)}`}`
    const on = d.heldPads.has(i)
    return { text, on, name: `Hold for ${text}`, look: on ? 'lit' : 'tint', color }
  }

  return (
    <svg className="surface" viewBox="0 0 420 426">
      <Press
        label="Loop in"
        className="round lit c-loop"
        x={26}
        y={22}
        on={d.loopIn !== null || s.looping}
        onDown={() => perf.loopIn(deck)}
      >
        <circle r={14} />
        <text y={26}>IN</text>
      </Press>
      <Press
        label="Loop out"
        className="round lit c-loop"
        x={74}
        y={22}
        on={s.looping}
        onDown={() => perf.loopOut(deck)}
      >
        <circle r={14} />
        <text y={26}>OUT</text>
      </Press>
      <Press
        label="4 beat loop, or leave the loop"
        className="round c-loop"
        x={124}
        y={22}
        on={s.looping}
        onDown={() => perf.loopToggle(deck)}
      >
        <circle r={11} />
        <text y={26}>4 BEAT/EXIT</text>
      </Press>
      <Press
        label="Halve the loop"
        className="round c-loop"
        x={278}
        y={22}
        onDown={() => perf.loopScale(deck, 0.5)}
      >
        <circle r={11} />
        <path d="M 3 -4 L -4 0 L 3 4 Z" />
        <text y={26}>1/2X</text>
      </Press>
      <Press
        label="Double the loop"
        className="round c-loop"
        x={322}
        y={22}
        onDown={() => perf.loopScale(deck, 2)}
      >
        <circle r={11} />
        <path d="M -3 -4 L 4 0 L -3 4 Z" />
        <text y={26}>2X</text>
      </Press>
      <Press
        label="Beat Sync"
        className="round sync"
        x={388}
        y={24}
        on={d.synced}
        onDown={() => perf.toggleSync(deck)}
      >
        <circle r={17} />
        <text className="inside" y={-1.5}>
          BEAT
        </text>
        <text className="inside" y={7.5}>
          SYNC
        </text>
      </Press>

      <g
        className={`jog${s.scratching ? ' touched' : ''}`}
        transform={`translate(${JOG.x} ${JOG.y})`}
      >
        <circle className="rim" r={106} />
        <g ref={platter}>
          {Array.from({ length: 20 }, (_, i) => (
            <ellipse
              className="dimple"
              key={i}
              cy={-96}
              rx={10}
              ry={5}
              transform={`rotate(${i * 18})`}
            />
          ))}
          <circle className="plate" r={85} />
          <circle className="groove" r={66} />
          <circle className="hub" r={40} />
          <circle className="teeth" r={34} pathLength={120} />
          <line className="mark" y1={-82} y2={-44} />
        </g>
        <text className="jog-letter" y={12}>
          {deck === 0 ? 'A' : 'B'}
        </text>
      </g>

      <g className={`shift${d.shift ? ' on' : ''}`} transform="translate(40 262)">
        <rect x={-16} y={-9} width={32} height={18} rx={4} />
        <text y={3.2}>SHIFT</text>
      </g>
      <Press
        label="Cue"
        className="big cue"
        x={40}
        y={316}
        on={s.loaded}
        onDown={() => session.cue(deck, true)}
        onUp={() => session.cue(deck, false)}
      >
        <circle r={30} />
        <text className="inside" y={4}>
          CUE
        </text>
      </Press>
      <Press
        label={s.playing ? 'Pause' : 'Play'}
        className="big play"
        x={40}
        y={388}
        on={s.playing}
        onDown={() => session.togglePlay(deck)}
      >
        <circle r={30} />
        <path d="M -11 -7 L 0 0 L -11 7 Z M 4 -7 h 3 v 14 h -3 Z M 10 -7 h 3 v 14 h -3 Z" />
      </Press>

      {MODES.map(([mode, label], i) => (
        <Press
          key={mode}
          label={`${label} pads`}
          className="mode"
          x={PAD_X + i * MODE_STEP}
          y={284}
          style={tint(MODE_VAR[mode])}
          on={d.padMode === mode}
          onDown={() => perf.setPadMode(deck, mode)}
        >
          <rect width={MODE_W} height={18} rx={4} />
          <text className="inside" x={MODE_W / 2} y={12.3}>
            {label}
          </text>
        </Press>
      ))}
      {Array.from({ length: 8 }, (_, i) => {
        const p = pad(i)
        return (
          <Press
            key={i}
            label={p.name}
            className={`pad ${p.look}${d.pressedPads.has(i) ? ' held' : ''}`}
            x={PAD_X + (i % 4) * PAD_STEP}
            y={i < 4 ? 308 : 366}
            style={{ '--c': p.color } as React.CSSProperties}
            on={p.on}
            onDown={(shift) => perf.pad(deck, d.padMode, i, true, shift || d.shift)}
            onUp={() => perf.pad(deck, d.padMode, i, false)}
            onClear={() => d.padMode === 'hotcue' && perf.clearHotCue(deck, i)}
          >
            <rect width={PAD_W} height={52} rx={6} />
            <text className="inside" x={PAD_W / 2} y={30}>
              {p.text}
            </text>
          </Press>
        )
      })}

      <g
        className={`slider tempo ${dragClass('down')}${d.fader01 === null ? ' unsure' : ''}`}
        {...dragProps({
          value: () => perf.decks[deck].fader01 ?? 0.5,
          change: (value) => perf.tempo(deck, value),
          direction: 'down',
          span: TEMPO_BOTTOM - TEMPO_TOP,
          reset: 0.5
        })}
      >
        <title>Tempo: drag up or down, double-click for 0%</title>
        <rect
          className="hit"
          x={372}
          y={TEMPO_TOP - 12}
          width={36}
          height={TEMPO_BOTTOM - TEMPO_TOP + 24}
        />
        {Array.from({ length: 11 }, (_, i) => {
          const y = TEMPO_TOP + ((TEMPO_BOTTOM - TEMPO_TOP) * i) / 10
          return <line className="tick" key={i} x1={376} x2={404} y1={y} y2={y} />
        })}
        <rect
          className="slot"
          x={387}
          y={TEMPO_TOP - 8}
          width={6}
          height={TEMPO_BOTTOM - TEMPO_TOP + 16}
          rx={3}
        />
        <g className="cap" ref={cap} transform={`translate(390 ${(TEMPO_TOP + TEMPO_BOTTOM) / 2})`}>
          <rect x={-15} y={-11} width={30} height={22} rx={3} />
          <line x1={-12} x2={12} y1={0} y2={0} />
        </g>
        <text x={370} y={TEMPO_TOP + 3}>
          −
        </text>
        <text x={370} y={TEMPO_BOTTOM + 3}>
          +
        </text>
        <text x={390} y={TEMPO_BOTTOM + 21}>
          TEMPO
        </text>
      </g>
      <Press
        label="Change the tempo range"
        className="range"
        x={390}
        y={228}
        onDown={() => perf.cycleRange(deck)}
      >
        <rect x={-22} y={-9} width={44} height={18} rx={4} />
        <text className="inside" y={3.5}>
          ±{Math.round(d.range * 100)}%
        </text>
      </Press>
    </svg>
  )
}
