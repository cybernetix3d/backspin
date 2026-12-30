// One deck of the FLX4, drawn in three parts that are panels of their own: the transport
// (cue, play, loop, tempo), the pads, and the jog wheel. Each keeps the hardware's look.
import { useRef, useState } from 'react'
import {
  BUILD_FX,
  JUMP_BEATS,
  KEY_SHIFTS,
  LOOP_BEATS,
  MODE_KEYS,
  PAD_FX,
  type PadMode
} from '../../controller/performance'
import { beatsText, FX_NAMES } from '../../shared/fx'
import { buildName } from './buildText'
import type { DeckId } from '../../shared/types'
import { dragClass, dragProps } from './drag'
import { hotCueVar, MODE_VAR, tint } from './palette'
import { keyFor } from './keys'
import { pitchText } from './mixerValues'
import { TRACK_MIME } from './drop'
import { Press } from './Press'
import { keyLabel, padLayout, tempoLayout, transportLayout } from './panelFit'
import { useBox } from './useBox'
import type { Session } from './session'
import { formatTime, livePosition, useFrame } from './useFrame'

/** Each pad mode's name on its key, and the short name used when the key is narrow. */
const MODE_NAMES: Record<PadMode, [string, string]> = {
  hotcue: ['HOT CUE', 'CUE'],
  padfx: ['PAD FX', 'FX'],
  beatjump: ['BEAT JUMP', 'JUMP'],
  sampler: ['SAMPLER', 'SMPL'],
  build: ['BUILD', 'BUILD'],
  padfx2: ['PAD FX 2', 'FX 2'],
  beatloop: ['BEAT LOOP', 'LOOP'],
  keyshift: ['KEY SHIFT', 'KEY']
}
/** Under this height a mode key has room for one line only, so its SHIFT mode is not shown. */
const TWO_LINE_KEY = 27
/** Long hot cue names are cut to fit on a pad. */
const shorten = (name: string): string => (name.length > 9 ? `${name.slice(0, 8)}…` : name)
/** The mode buttons share the width of the four pad columns. */

/** Room kept clear at the top of the pads for the panel's move handle. */
const GRIP_ROOM = 14
/** The platter turns like a 33 1/3 rpm record. */
const SECONDS_PER_TURN = 1.8

interface Part {
  session: Session
  deck: DeckId
}

/** Redraws a part of the deck when anything its buttons show has changed. */
function useDeckRedraw(session: Session, deck: DeckId): void {
  const { perf } = session
  const [, redraw] = useState('')
  useFrame(() => {
    const s = session.engine.state[deck]
    const d = perf.decks[deck]
    const build = perf.builds.view(deck)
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
        d.keyShift,
        d.keyLock,
        session.sampler.version,
        d.loopIn,
        perf.builds.version,
        build.armed?.pad,
        build.armed?.recipe.name,
        build.armed?.recipe.bars,
        build.armed?.recipe.kind,
        build.building,
        d.fader01 === null,
        d.range,
        JSON.stringify(d.hotCues),
        [...d.heldPads].join(),
        [...d.pressedPads].join()
      ].join('|')
    )
  })
}

/**
 * In SAMPLER mode a library track dropped on a pad goes into that pad's slot, instead of
 * loading the deck as a drop elsewhere on the panel does.
 */
function samplerDrop(session: Session): React.SVGAttributes<SVGSVGElement> {
  const slotAt = (ev: React.DragEvent): number => {
    const part = (ev.target as Element).closest('[data-part^="slot"]')?.getAttribute('data-part')
    return part === null || part === undefined ? -1 : Number(part.slice(4))
  }
  return {
    onDragOver: (ev) => {
      if (slotAt(ev) < 0) return
      ev.preventDefault()
      ev.stopPropagation()
    },
    onDrop: (ev) => {
      const slot = slotAt(ev)
      if (slot < 0) return
      ev.preventDefault()
      ev.stopPropagation()
      const path = ev.dataTransfer.getData(TRACK_MIME)
      if (path === '') return
      const name = session.library.track(path)?.title || path.replace(/^.*[\\/]/, '')
      void session.sampler.load(slot, path, name)
    }
  }
}

/** The deck's 8 pads and the mode buttons above them. */
export function DeckPads({
  session,
  deck,
  grip = true
}: Part & {
  /** Whether the panel has a move handle to keep clear of. */
  grip?: boolean
}): React.JSX.Element {
  const { perf } = session
  useDeckRedraw(session, deck)
  const d = perf.decks[deck]
  const loopPad = perf.activeLoopPad(deck)
  const build = perf.builds.view(deck)
  const frame = useRef<SVGSVGElement>(null)
  const box = useBox(frame, { w: 274, h: 142 })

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
    if (d.padMode === 'padfx2') {
      const active = build.armed
      const armed = active?.pad === i
      const text = buildName(armed ? active.recipe : perf.builds.recipes[i])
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
    if (d.padMode === 'keyshift') {
      const n = KEY_SHIFTS[i]
      const on = d.keyShift === n
      return {
        text: n > 0 ? `+${n}` : String(n),
        on,
        name: on
          ? `Key moved ${n} semitones. Press again to put it back`
          : `Move the key ${n} semitones. SHIFT and a pad puts it back`,
        look: on ? 'lit' : 'tint',
        color
      }
    }
    if (d.padMode === 'sampler') {
      const slot = session.sampler.slots[i]
      const playing = session.sampler.playing[i]
      return slot === null
        ? {
            text: String(i + 1),
            on: false,
            name: `Sampler slot ${i + 1} is empty: drag a track from the library onto it`,
            look: 'empty',
            color
          }
        : {
            text: shorten(slot),
            on: playing,
            name: `Play ${slot}. SHIFT and the pad stops it. Drop another track here to replace it`,
            look: playing ? 'lit' : 'tint',
            color
          }
    }
    const fx = (d.padMode === 'build' ? BUILD_FX : PAD_FX)[i]
    const text = `${FX_NAMES[fx.kind]}${fx.kind === 'reverb' ? '' : ` ${beatsText(fx.beats)}`}`
    const on = d.heldPads.has(i)
    return { text, on, name: `Hold for ${text}`, look: on ? 'lit' : 'tint', color }
  }

  // The top keeps a strip clear for the panel's move handle.
  const clear = grip ? GRIP_ROOM : 0
  const L = padLayout(box.w, box.h - clear)
  L.top += clear
  return (
    <svg
      className="surface pads-part"
      ref={frame}
      viewBox={`0 0 ${box.w} ${box.h}`}
      aria-label="Pads"
      {...(d.padMode === 'sampler' ? samplerDrop(session) : {})}
    >
      {MODE_KEYS.map(([main, alt], i) => {
        // As on the FLX4: SHIFT held shows and picks the mode under each key.
        const shown = d.shift || d.padMode === alt ? alt : main
        const other = shown === main ? alt : main
        const hint =
          alt === 'padfx2'
            ? ' (programmed build-ups)'
            : alt === 'build'
              ? ' (hold for effects)'
              : ''
        const two = L.modeH >= TWO_LINE_KEY
        const fit = keyLabel(...MODE_NAMES[shown], L.modeW, two ? L.modeFont * 0.92 : L.modeFont)
        const small = keyLabel(...MODE_NAMES[other], L.modeW, L.modeFont * 0.62)
        const mid = L.modeH / 2 + (two ? -small.font * 0.45 : 0)
        return (
          <Press
            key={main}
            label={`${MODE_NAMES[main][0]} pads. With SHIFT held, or shift-click: ${MODE_NAMES[alt][0]}${hint}`}
            className={`mode${two ? ' two' : ''}`}
            x={L.left + i * (L.modeW + 6)}
            y={L.top}
            style={tint(MODE_VAR[shown])}
            on={d.padMode === main || d.padMode === alt}
            onDown={(shift) => perf.setPadMode(deck, shift || d.shift ? alt : main)}
          >
            <rect width={L.modeW} height={L.modeH} rx={Math.min(5, L.modeH / 4)} />
            <text
              className="inside"
              x={L.modeW / 2}
              y={mid + fit.font * 0.36}
              style={{ fontSize: fit.font }}
            >
              {fit.text}
            </text>
            {two ? (
              <text
                className="inside alt"
                x={L.modeW / 2}
                y={mid + fit.font * 0.36 + small.font + 3}
                style={{ fontSize: small.font }}
              >
                {small.text}
              </text>
            ) : null}
          </Press>
        )
      })}
      {Array.from({ length: 8 }, (_, i) => {
        const p = pad(i)
        // The condensed pad font is narrower than the uppercase mode keys.
        const width = Math.max(6, L.padW - 6)
        const font = Math.min(L.padFont, width / (0.48 * Math.max(1, p.text.length)))
        return (
          <Press
            key={i}
            label={p.name}
            hint={`${p.name} (${keyFor(deck, i)} on the keyboard)`}
            className={`pad ${p.look}${d.pressedPads.has(i) ? ' held' : ''}`}
            x={L.left + (i % 4) * (L.padW + L.gap)}
            y={L.top + L.modeH + L.gap + (i < 4 ? 0 : L.padH + L.gap)}
            style={{ '--c': p.color } as React.CSSProperties}
            on={p.on}
            onDown={(shift) => perf.pad(deck, d.padMode, i, true, shift || d.shift)}
            onUp={() => perf.pad(deck, d.padMode, i, false)}
            onClear={() => {
              if (d.padMode === 'hotcue') perf.clearHotCue(deck, i)
              else if (d.padMode === 'sampler') session.sampler.clear(i)
            }}
            part={d.padMode === 'sampler' ? `slot${i}` : undefined}
          >
            <rect width={L.padW} height={L.padH} rx={L.radius} />
            <text
              className="inside"
              x={L.padW / 2}
              y={L.padH / 2 + font * 0.36}
              style={{ fontSize: font }}
            >
              {p.text}
            </text>
          </Press>
        )
      })}
    </svg>
  )
}

/** Cue and play, the loop keys and a small jog wheel, sized to the panel. */
export function DeckTransport({ session, deck }: Part): React.JSX.Element {
  const { perf } = session
  useDeckRedraw(session, deck)
  const frame = useRef<SVGSVGElement>(null)
  const box = useBox(frame, { w: 640, h: 100 })
  const { w, h } = box
  const L = transportLayout(w, h)
  // Deck B is drawn mirrored, so its wheel faces the mixer too.
  const at = (x: number): number => (deck === 0 ? x : w - x)

  const spot = useRef<SVGGElement>(null)
  const bpm = useRef<SVGTextElement>(null)
  const pitch = useRef<SVGTextElement>(null)
  const drawn = useRef({ angle: -1, bpm: '', pitch: '' })
  const [touched, setTouched] = useState(false)
  useFrame((now) => {
    const was = drawn.current
    const s = session.engine.state[deck]
    if (s.scratching !== touched) setTouched(s.scratching)
    const angle =
      Math.round(((livePosition(s, session.engine.stateAt, now) / SECONDS_PER_TURN) % 1) * 3600) /
      10
    if (angle !== was.angle) {
      was.angle = angle
      spot.current?.setAttribute('transform', `rotate(${angle})`)
    }
    const real = perf.bpm(deck)
    const shownBpm = real === null ? '-' : real.toFixed(2)
    if (shownBpm !== was.bpm && bpm.current !== null) bpm.current.textContent = was.bpm = shownBpm
    const shownPitch = pitchText(s.rate)
    if (shownPitch !== was.pitch && pitch.current !== null)
      pitch.current.textContent = was.pitch = shownPitch
  })
  const s = session.engine.state[deck]
  const d = perf.decks[deck]

  const { bigR } = L
  const cueAt = L.stacked ? { x: at(4 + bigR), y: h / 2 - bigR - 4 } : { x: at(4 + bigR), y: h / 2 }
  const playAt = L.stacked
    ? { x: at(4 + bigR), y: h / 2 + bigR + 4 }
    : { x: at(4 + bigR * 3 + 10), y: h / 2 }
  const K = L.keys
  const keyAt = (i: number): { x: number; y: number } => {
    const col = i % K.cols
    const row = Math.floor(i / K.cols)
    // Deck B's block sits mirrored, but its keys still read left to right.
    const blockW = K.cols * K.w + (K.cols - 1) * K.gap
    const start = deck === 0 ? K.left : w - K.left - blockW
    return { x: start + col * (K.w + K.gap), y: K.top + row * (K.h + K.gap) }
  }
  const keys: {
    label: string
    hint?: string
    text: string
    on?: boolean
    lit?: boolean
    down: () => void
  }[] = [
    {
      label: 'Loop in',
      hint: 'Loop in: start a loop here',
      text: 'IN',
      lit: true,
      on: d.loopIn !== null || s.looping,
      down: () => perf.loopIn(deck)
    },
    {
      label: 'Loop out',
      hint: 'Loop out: end the loop here and play it',
      text: 'OUT',
      lit: true,
      on: s.looping,
      down: () => perf.loopOut(deck)
    },
    {
      label: '4 beat loop, or leave the loop',
      hint: `4 beat loop, or leave the loop (${keyFor(deck, 'loop')} on the keyboard)`,
      text: s.looping ? 'EXIT' : '4 BEAT',
      on: s.looping,
      down: () => perf.loopToggle(deck)
    },
    { label: 'Halve the loop', text: '½X', down: () => perf.loopScale(deck, 0.5) },
    { label: 'Double the loop', text: '2X', down: () => perf.loopScale(deck, 2) }
  ]
  const shiftAt = keyAt(5)
  const J = { ...L.jog, x: at(L.jog.x) }
  const firstKey = keyAt(0)

  return (
    <svg className="surface transport" ref={frame} viewBox={`0 0 ${w} ${h}`} aria-label="Transport">
      <Press
        label="Cue"
        hint={`Cue (${keyFor(deck, 'cue')} on the keyboard). Stopped: marks this place, and plays while held there. Playing: goes back and stops`}
        className="big cue"
        x={cueAt.x}
        y={cueAt.y}
        on={s.loaded}
        onDown={() => session.cue(deck, true)}
        onUp={() => session.cue(deck, false)}
      >
        <circle r={bigR} />
        <text className="inside" y={bigR * 0.17} style={{ fontSize: bigR * 0.5 }}>
          CUE
        </text>
      </Press>
      <Press
        label={s.playing ? 'Pause' : 'Play'}
        hint={`${s.playing ? 'Pause' : 'Play'} (${keyFor(deck, 'play')} on the keyboard)`}
        className="big play"
        x={playAt.x}
        y={playAt.y}
        on={s.playing}
        onDown={() => session.togglePlay(deck)}
      >
        <circle r={bigR} />
        <path
          transform={`scale(${bigR / 30})`}
          d="M -11 -7 L 0 0 L -11 7 Z M 4 -7 h 3 v 14 h -3 Z M 10 -7 h 3 v 14 h -3 Z"
        />
      </Press>

      <text className="caption" x={firstKey.x} y={K.captionY}>
        LOOP
      </text>
      {keys.map((k, i) => {
        const p = keyAt(i)
        return (
          <Press
            key={k.label}
            label={k.label}
            hint={k.hint}
            className={`key c-loop${k.lit ? ' lit' : ''}`}
            x={p.x}
            y={p.y}
            on={k.on}
            onDown={k.down}
          >
            <rect width={K.w} height={K.h} rx={4} />
            <text
              className="inside"
              x={K.w / 2}
              y={K.h / 2 + K.font * 0.36}
              style={{ fontSize: K.font }}
            >
              {k.text}
            </text>
          </Press>
        )
      })}
      <Press
        label={
          d.shift
            ? 'Shift is on for the next pad or mode key. Click to turn it off'
            : 'Shift: click, then a pad or mode key. Holding Shift on the keyboard works too'
        }
        className={`shift${d.shift ? ' on' : ''}`}
        x={shiftAt.x}
        y={shiftAt.y}
        on={d.shift}
        onDown={() => perf.toggleShiftLatch(deck)}
      >
        <rect width={K.w} height={K.h} rx={4} />
        <text x={K.w / 2} y={K.h / 2 + K.font * 0.36} style={{ fontSize: K.font }}>
          SHIFT
        </text>
      </Press>

      <g
        className={`jog${touched ? ' touched' : ''}`}
        transform={`translate(${J.x} ${J.y})`}
        display={J.r > 0 ? undefined : 'none'}
      >
        <title>The jog wheel: its dot turns with the track</title>
        <circle className="ring" r={Math.max(0, J.r - Math.max(1.5, J.r * 0.05))} />
        <g ref={spot}>
          <circle
            className="spot"
            cy={-(J.r - Math.max(1.5, J.r * 0.05))}
            r={Math.max(2.5, J.r * 0.07)}
          />
        </g>
        <text className="jog-bpm" y={J.r * 0.06} style={{ fontSize: J.r * 0.38 }} ref={bpm}>
          -
        </text>
        <text
          className="jog-pitch"
          y={J.r * 0.4}
          style={{ fontSize: Math.max(8, J.r * 0.16) }}
          ref={pitch}
        >
          ±0.0%
        </text>
      </g>
    </svg>
  )
}

/**
 * The tempo fader, in a strip of its own that runs the full height of its deck's column
 * beside the mixer, long like the one on the FLX4 (2026-12-17, Tim: "much bigger").
 * Up is minus, as on the controller.
 */
export function DeckTempo({ session, deck }: Part): React.JSX.Element {
  const { perf } = session
  useDeckRedraw(session, deck)
  const frame = useRef<SVGSVGElement>(null)
  const { w, h } = useBox(frame, { w: 58, h: 400 })
  const T = tempoLayout(w, h)
  const { top, bottom } = T
  const cap = useRef<SVGGElement>(null)
  const readout = useRef<SVGTextElement>(null)
  const drawn = useRef({ fader: -1, top, bottom, pitch: '' })
  useFrame(() => {
    const was = drawn.current
    const fader = perf.decks[deck].fader01 ?? 0.5
    if (fader !== was.fader || was.top !== top || was.bottom !== bottom) {
      Object.assign(was, { fader, top, bottom })
      cap.current?.setAttribute('transform', `translate(0 ${top + (bottom - top) * fader})`)
    }
    const shown = pitchText(session.engine.state[deck].rate)
    if (shown !== was.pitch && readout.current !== null)
      readout.current.textContent = was.pitch = shown
  })
  const d = perf.decks[deck]
  const x = T.x

  return (
    <svg
      className="surface tempo-strip"
      ref={frame}
      viewBox={`0 0 ${w} ${h}`}
      aria-label={`Deck ${deck === 0 ? 'A' : 'B'} tempo`}
    >
      <text className="caption" x={x} y={14} textAnchor="middle">
        TEMPO
      </text>
      <Press
        label="Change the tempo range"
        className="range"
        x={x}
        y={T.rangeY}
        onDown={() => perf.cycleRange(deck)}
      >
        <rect x={-w / 2 + 5} y={-11} width={w - 10} height={22} rx={4} />
        <text className="inside" y={4}>
          ±{Math.round(d.range * 100)}%
        </text>
      </Press>
      <g
        className={`slider tempo ${dragClass('down')}${d.fader01 === null ? ' unsure' : ''}`}
        {...dragProps({
          value: () => perf.decks[deck].fader01 ?? 0.5,
          change: (value) => perf.tempo(deck, value),
          direction: 'down',
          span: bottom - top,
          reset: 0.5
        })}
      >
        <title>Tempo: drag up or down, double-click for 0%</title>
        <rect className="hit" x={0} y={top - 12} width={w} height={bottom - top + 24} />
        {Array.from({ length: 21 }, (_, i) => {
          const y = top + ((bottom - top) * i) / 20
          const half = i === 10 ? w / 2 - 3 : i % 5 === 0 ? w / 2 - 9 : w / 2 - 15
          return <line className="tick" key={i} x1={x - half} x2={x + half} y1={y} y2={y} />
        })}
        <rect className="slot" x={x - 3} y={top - 4} width={6} height={bottom - top + 8} rx={3} />
        <g className="cap" ref={cap} transform={`translate(0 ${(top + bottom) / 2})`}>
          <rect x={x - T.capW / 2} y={-T.capH / 2} width={T.capW} height={T.capH} rx={3} />
          <line x1={x - T.capW / 2 + 4} x2={x + T.capW / 2 - 4} y1={0} y2={0} />
        </g>
      </g>
      <text className="tempo-readout" x={x} y={T.readoutY} textAnchor="middle" ref={readout}>
        ±0.0%
      </text>
    </svg>
  )
}
