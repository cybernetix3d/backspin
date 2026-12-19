import { useEffect, useRef, useState } from 'react'
import type { DeckId } from '../../shared/types'
import { drawBands } from './bandsDraw'
import { useDeckDrop } from './drop'
import type { DeckTrack, Session } from './session'
import { cssVar, fitCanvas, livePosition, useFrame } from './useFrame'
import { BeatGridKeys } from './BeatGridKeys'
import { barStart, BEATS_PER_BAR, BEATS_PER_PHRASE } from '../../audio/beatgrid'
import { hotCueVar } from './palette'
import { useScrub, waveZoom, zoomSpan } from './scrub'
import { drawDropFlags, dropsKey, shadeBuild } from './dropsDraw'
import { OverviewDrops } from './OverviewDrops'

const cueFont = "'Hanken Grotesk', sans-serif"

interface Props {
  session: Session
  deck: DeckId
  track: DeckTrack | null
}

/** Keep both playheads centred, even if just one deck has a grid. */
export function PerformanceWave(props: Props): React.JSX.Element {
  const { session, deck, track } = props
  const label = useRef<HTMLSpanElement>(null)
  const distance = useRef<HTMLElement>(null)
  useFrame((now) => {
    const title = label.current
    const value = distance.current
    if (!title || !value) return
    const s = session.engine.state[deck]
    const pos = livePosition(s, session.engine.stateAt, now)
    const cues = session.perf.decks[deck].hotCues
    let index = -1
    let remaining = Infinity
    for (let i = 0; i < cues.length; i++) {
      const cue = cues[i]
      if (!cue || cue.sec < pos || cue.sec - pos >= remaining) continue
      index = i
      remaining = cue.sec - pos
    }
    const cue = cues[index]
    const name = cue
      ? 'ABCDEFGH'[index] + ' · ' + (cue.name || 'Hot cue')
      : track
        ? 'Track end'
        : 'Next cue'
    const seconds = (cue ? remaining : Math.max(0, s.durationSec - pos)) / Math.max(0.01, s.rate)
    const time = track
      ? seconds < 10
        ? seconds.toFixed(1) + ' s'
        : Math.ceil(seconds) + ' s'
      : '—'
    if (title.textContent !== name) {
      title.textContent = name
      title.style.color = cue ? (cue.color ?? 'var(' + hotCueVar(index) + ')') : ''
    }
    if (value.textContent !== time) value.textContent = time
  })
  return (
    <div className={'performance-wave ' + (deck === 0 ? 'a' : 'b')}>
      <div className="cue-ahead" title="Time to the next hot cue at this tempo">
        <div className="wave-tag">{'AB'[deck]}</div>
        <span ref={label} />
        <b ref={distance} />
      </div>
      <ZoomWave {...props} />
      <BeatGridKeys {...props} />
    </div>
  )
}

/** The big scrolling waveform: the track moves under a fixed centre playhead. */
export function ZoomWave({ session, deck, track }: Props): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const colors = useRef({ loop: '', ink: '', text: '', bar: '', cues: [] as string[] })
  const letter = deck === 0 ? 'a' : 'b'
  const { dropping, dropProps } = useDeckDrop(session, deck)
  const scrubProps = useScrub(session.engine, deck)

  useEffect(() => {
    colors.current = {
      loop: cssVar('--loop'),
      ink: cssVar('--accent-ink'),
      text: cssVar('--text'),
      bar: cssVar('--bar'),
      cues: Array.from({ length: 8 }, (_, i) => cssVar(hotCueVar(i)))
    }
  }, [])

  const last = useRef({
    pos: -1,
    track: null as DeckTrack | null,
    cue: -1,
    rate: 1,
    marks: '',
    zoom: 0,
    bar: ''
  })
  const barRef = useRef<HTMLSpanElement>(null)

  useFrame((now) => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const resized = fitCanvas(canvas)
    const s = session.engine.state[deck]
    const pos = track === null ? 0 : livePosition(s, session.engine.stateAt, now)
    const was = last.current
    const cues = session.perf.decks[deck].hotCues
    const memory = session.perf.decks[deck].memoryCues
    const drops = session.perf.builds.view(deck)
    const marks = `${JSON.stringify(cues)} ${JSON.stringify(memory)} ${s.looping} ${s.loopStartSec} ${s.loopEndSec} ${dropsKey(drops, now)}`
    // Where the playhead is in the bars, as bar.beat: 17.3 is the third beat of bar 17.
    const grid = track?.grid ?? null
    let bar = ''
    if (grid !== null) {
      // Before the first bar it counts up through bar 0, as a lead-in.
      const n = Math.floor((pos - barStart(grid)) / (60 / grid.bpm) + 1e-6)
      const inBar = ((n % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR
      bar = `${Math.floor(n / BEATS_PER_BAR) + 1}.${inBar + 1}`
    }
    if (bar !== was.bar && barRef.current !== null) barRef.current.textContent = was.bar = bar
    if (
      !resized &&
      was.zoom === waveZoom.seconds &&
      was.marks === marks &&
      was.pos === pos &&
      was.track === track &&
      was.cue === s.cueSec &&
      was.rate === s.rate
    )
      return
    was.rate = s.rate
    was.zoom = waveZoom.seconds
    was.marks = marks
    was.pos = pos
    was.track = track
    was.cue = s.cueSec

    const g = canvas.getContext('2d')
    if (g === null) return
    const w = canvas.width
    const h = canvas.height
    g.clearRect(0, 0, w, h)
    if (track === null) return

    const { zoom } = track
    const dpr = window.devicePixelRatio || 1
    const bucketsPerSec = track.sampleRate / zoom.samplesPerBucket
    // The width always shows the same playing time, so a faster track is squeezed
    // and a slower one stretched: beats on the two decks line up when tempos match.
    const span = zoomSpan(s.rate, waveZoom.seconds)
    const pxPerSec = w / span
    const t0 = pos - span / 2
    const first = Math.max(0, Math.floor(t0 * bucketsPerSec))
    const lastBucket = Math.min(zoom.low.length - 1, Math.ceil((t0 + span) * bucketsPerSec))

    if (s.looping) {
      g.fillStyle = colors.current.loop
      g.globalAlpha = 0.22
      g.fillRect((s.loopStartSec - t0) * pxPerSec, 0, (s.loopEndSec - s.loopStartSec) * pxPerSec, h)
      g.globalAlpha = 1
    }
    shadeBuild(g, drops, (sec) => (sec - t0) * pxPerSec, h)
    drawBands(g, zoom, first, lastBucket, (b) => (b / bucketsPerSec - t0) * pxPerSec)

    const line = (sec: number, width: number): number => {
      const x = (sec - t0) * pxPerSec
      if (x > -width && x < w) g.fillRect(x, 0, width * dpr, h)
      return x
    }
    g.font = `700 ${10 * dpr}px ${cueFont}`
    g.textBaseline = 'middle'
    // Beats, so the two decks can be lined up by eye: a faint line with a clear tick at each end.
    // Bars start on a red one, as in rekordbox, and every 16 beats a stronger red one.
    if (track.grid !== null) {
      const beat = 60 / track.grid.bpm
      const bar = barStart(track.grid)
      const from = Math.max(0, Math.ceil((t0 - track.grid.firstBeatSec) / beat))
      for (
        let b = from;
        track.grid.firstBeatSec + b * beat < Math.min(t0 + span, track.durationSec);
        b++
      ) {
        const at = track.grid.firstBeatSec + b * beat
        const n = Math.round((at - bar) / beat)
        const inBar = ((n % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR
        const phrase = ((n % BEATS_PER_PHRASE) + BEATS_PER_PHRASE) % BEATS_PER_PHRASE === 0
        g.fillStyle = inBar === 0 ? colors.current.bar : colors.current.text
        g.globalAlpha = phrase ? 0.75 : inBar === 0 ? 0.4 : 0.22
        const x = line(at, phrase ? 2 : 1)
        const tick = (phrase ? 9 : inBar === 0 ? 7 : 5) * dpr
        const wide = (phrase ? 3 : inBar === 0 ? 2 : 1.5) * dpr
        g.globalAlpha = 0.95
        g.fillRect(x, 0, wide, tick)
        g.fillRect(x, h - tick, wide, tick)
        // Bar numbers, at every bar when there is room and every phrase when zoomed out.
        const room = (BEATS_PER_BAR * beat * pxPerSec) / dpr
        if (n >= 0 && inBar === 0 && (room >= 34 || phrase)) {
          g.fillStyle = colors.current.text
          g.globalAlpha = phrase ? 0.9 : 0.55
          g.textAlign = 'left'
          g.fillText(String(n / BEATS_PER_BAR + 1), x + 4 * dpr, tick + 7 * dpr)
          g.textAlign = 'center'
        }
      }
      g.globalAlpha = 1
    }
    // Hot cues: a lettered flag, like the pads
    g.font = `700 ${10 * dpr}px ${cueFont}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    cues.forEach((at, i) => {
      if (at === null) return
      // rekordbox's colour for the cue if it came with one
      g.fillStyle = at.color ?? colors.current.cues[i]
      const x = line(at.sec, 2)
      if (x < -20 * dpr || x > w) return
      g.fillRect(x, 0, 14 * dpr, 14 * dpr)
      g.fillStyle = colors.current.ink
      g.fillText('ABCDEFGH'[i], x + 7 * dpr, 7.5 * dpr)
      if (at.name !== '') {
        g.textAlign = 'left'
        g.fillStyle = colors.current.text
        g.fillText(at.name, x + 18 * dpr, 7.5 * dpr)
        g.textAlign = 'center'
      }
    })

    // Memory cues: red markers along the bottom, as in rekordbox; a saved loop is a bar.
    for (const m of memory) {
      const x = (m.sec - t0) * pxPerSec
      if (m.endSec !== null) {
        g.fillStyle = colors.current.loop
        g.globalAlpha = 0.85
        g.fillRect(x, h - 4 * dpr, (m.endSec - m.sec) * pxPerSec, 4 * dpr)
        g.globalAlpha = 1
      }
      if (x < -10 * dpr || x > w + 10 * dpr) continue
      g.fillStyle = m.endSec === null ? colors.current.bar : colors.current.loop
      g.beginPath()
      g.moveTo(x - 6 * dpr, h)
      g.lineTo(x + 6 * dpr, h)
      g.lineTo(x, h - 9 * dpr)
      g.fill()
      if (m.name !== '') {
        g.textAlign = 'left'
        g.fillStyle = colors.current.text
        g.fillText(m.name, x + 9 * dpr, h - 7 * dpr)
        g.textAlign = 'center'
      }
    }

    drawDropFlags(g, drops, (sec) => (sec - t0) * pxPerSec, w, h, true, now)

    // The cue point
    const cueX = (s.cueSec - t0) * pxPerSec
    if (cueX >= 0 && cueX <= w) {
      g.fillStyle = colors.current.text
      g.globalAlpha = 0.85
      g.fillRect(cueX, 0, Math.max(1, dpr), h)
      g.beginPath()
      g.moveTo(cueX, h)
      g.lineTo(cueX + 9 * dpr, h)
      g.lineTo(cueX, h - 9 * dpr)
      g.fill()
      g.globalAlpha = 1
    }
  })

  return (
    <div
      className={`wave ${letter}${dropping ? ' dropping' : ''}${track !== null ? ' scrub' : ''}`}
      title={
        track !== null ? 'Drag to move through the track, like the top of the jog wheel' : undefined
      }
      {...dropProps}
      {...scrubProps}
      onWheel={(ev) => {
        if (track === null || ev.deltaY === 0) return
        waveZoom.step(ev.deltaY < 0 ? -1 : 1)
      }}
    >
      <canvas ref={canvasRef} aria-hidden="true" />
      {track === null ? (
        <div className="wave-empty">
          <button
            type="button"
            onClick={() => void session.pickAndLoad(deck)}
            disabled={session.view.decks[deck].loading}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M2 8v4m4-8v12M10 1v18m4-14v10m4-7v4" />
            </svg>
            {session.view.decks[deck].loading ? 'Loading…' : 'Load deck ' + letter.toUpperCase()}
          </button>
          <span>or drop a track here</span>
        </div>
      ) : null}
      {track !== null ? <div className="playhead" /> : null}
      <div className="wave-tag">{letter.toUpperCase()}</div>
      {track !== null ? (
        <>
          <span className="wave-bar" ref={barRef} title="Bar and beat at the playhead" />
          <span
            className="wave-zoom"
            onPointerDown={(ev) => ev.stopPropagation()}
            title="Zoom both waveforms. The mouse wheel over a waveform zooms too"
          >
            <button type="button" aria-label="Zoom out" onClick={() => waveZoom.step(1)}>
              −
            </button>
            <button type="button" aria-label="Zoom in" onClick={() => waveZoom.step(-1)}>
              +
            </button>
          </span>
        </>
      ) : null}
    </div>
  )
}

/** The whole track at a glance. Click to jump while the deck is paused. */
/** Memory cues and saved loops on the whole-track overview, as small red marks. */
function OverviewMemory({ session, deck }: { session: Session; deck: DeckId }): React.JSX.Element {
  const [memory, setMemory] = useState(session.perf.decks[deck].memoryCues)
  const [length, setLength] = useState(0)
  useFrame(() => {
    const now = session.perf.decks[deck].memoryCues
    if (now !== memory) setMemory(now)
    const d = session.engine.state[deck].durationSec
    if (d !== length) setLength(d)
  })
  if (length <= 0) return <></>
  const at = (sec: number): string => `${((sec / length) * 100).toFixed(3)}%`
  return (
    <>
      {memory.map((m) => (
        <span
          key={`${m.sec}-${m.endSec}`}
          className={`strip-memory${m.endSec === null ? '' : ' loop'}`}
          style={{
            left: at(m.sec),
            ...(m.endSec === null ? {} : { width: at(m.endSec - m.sec) })
          }}
        />
      ))}
    </>
  )
}

export function Overview({ session, deck, track }: Props): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const playedRef = useRef<HTMLDivElement>(null)

  // The waveform itself only changes with the track or the window size.
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const draw = (): void => {
      fitCanvas(canvas)
      const g = canvas.getContext('2d')
      if (g === null) return
      const w = canvas.width
      g.clearRect(0, 0, w, canvas.height)
      if (track === null) return
      const { overview } = track
      const points = overview.low.length
      drawBands(g, overview, 0, points - 1, (i) => (i / points) * w)
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [track])

  useFrame((now) => {
    const s = session.engine.state[deck]
    const fraction =
      track === null || s.durationSec <= 0
        ? 0
        : livePosition(s, session.engine.stateAt, now) / s.durationSec
    const pct = `${(fraction * 100).toFixed(3)}%`
    if (headRef.current !== null) headRef.current.style.left = pct
    if (playedRef.current !== null) playedRef.current.style.width = pct
  })

  // Click anywhere to jump there, or hold and drag through the track, playing or not.
  const jump = (ev: React.PointerEvent<HTMLDivElement>): void => {
    const s = session.engine.state[deck]
    if (track === null || s.durationSec <= 0) return
    const box = ev.currentTarget.getBoundingClientRect()
    const fraction = Math.min(1, Math.max(0, (ev.clientX - box.left) / box.width))
    session.seek(deck, fraction * s.durationSec)
  }

  return (
    <div
      className="strip"
      title="Click or drag to move through the track"
      onPointerDown={(ev) => {
        if (ev.button !== 0) return
        ev.currentTarget.setPointerCapture(ev.pointerId)
        jump(ev)
      }}
      onPointerMove={(ev) => {
        if (ev.currentTarget.hasPointerCapture(ev.pointerId)) jump(ev)
      }}
    >
      <canvas ref={canvasRef} aria-hidden="true" />
      <OverviewDrops session={session} deck={deck} track={track} />
      {track !== null ? <OverviewMemory session={session} deck={deck} /> : null}
      {track !== null ? (
        <>
          <div className="strip-played" ref={playedRef} />
          {session.perf.decks[deck].hotCues.map(
            (cue, i) =>
              cue && (
                <span
                  key={i}
                  className="hot-flag"
                  title={'ABCDEFGH'[i] + ' ' + cue.name}
                  style={{
                    left: (100 * cue.sec) / track.durationSec + '%',
                    background: cue.color ?? 'var(' + hotCueVar(i) + ')'
                  }}
                />
              )
          )}
          <div className="strip-head" ref={headRef} />
        </>
      ) : null}
    </div>
  )
}
