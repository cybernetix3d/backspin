import { useEffect, useRef } from 'react'
import type { DeckId } from '../../shared/types'
import { useDeckDrop } from './drop'
import type { DeckTrack, Session } from './session'
import { cssVar, fitCanvas, livePosition, useFrame } from './useFrame'

/** Seconds of playing time shown across the scrolling waveform. */
const ZOOM_SECONDS = 8

interface Props {
  session: Session
  deck: DeckId
  track: DeckTrack | null
}

/** The big scrolling waveform: the track moves under a fixed centre playhead. */
export function ZoomWave({ session, deck, track }: Props): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const colors = useRef({ main: '', cue: '', pads: [] as string[] })
  const letter = deck === 0 ? 'a' : 'b'
  const { dropping, dropProps } = useDeckDrop(session, deck)

  useEffect(() => {
    colors.current = { main: cssVar(`--${letter}`), cue: cssVar('--text'), pads: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => cssVar(`--c${i}`)) }
  }, [letter])

  const last = useRef({ pos: -1, track: null as DeckTrack | null, cue: -1, rate: 1, marks: '' })

  useFrame((now) => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const resized = fitCanvas(canvas)
    const s = session.engine.state[deck]
    const pos = track === null ? 0 : livePosition(s, session.engine.stateAt, now)
    const was = last.current
    const cues = session.perf.decks[deck].hotCues
    const marks = `${cues.join()} ${s.looping} ${s.loopStartSec} ${s.loopEndSec}`
    if (!resized && was.marks === marks && was.pos === pos && was.track === track && was.cue === s.cueSec && was.rate === s.rate) return
    was.rate = s.rate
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

    const { min, max, samplesPerBucket } = track.zoom
    const dpr = window.devicePixelRatio || 1
    const bucketsPerSec = track.sampleRate / samplesPerBucket
    // The width always shows the same playing time, so a faster track is squeezed
    // and a slower one stretched: beats on the two decks line up when tempos match.
    const span = ZOOM_SECONDS * Math.min(4, Math.max(0.25, s.rate))
    const pxPerSec = w / span
    const pxPerBucket = pxPerSec / bucketsPerSec
    const t0 = pos - span / 2
    const first = Math.max(0, Math.floor(t0 * bucketsPerSec))
    const lastBucket = Math.min(min.length - 1, Math.ceil((t0 + span) * bucketsPerSec))
    const mid = h / 2
    const scale = mid * 0.94
    const barWidth = Math.max(1, pxPerBucket + 0.5)

    g.fillStyle = colors.current.main
    g.beginPath()
    for (let b = first; b <= lastBucket; b++) {
      const x = (b / bucketsPerSec - t0) * pxPerSec
      const top = mid - max[b] * scale
      const height = Math.max(1, (max[b] - min[b]) * scale)
      g.rect(x, top, barWidth, height)
    }
    g.fill()

    const line = (sec: number, width: number): number => {
      const x = (sec - t0) * pxPerSec
      if (x > -width && x < w) g.fillRect(x, 0, width * dpr, h)
      return x
    }
    // Beats, so the two decks can be lined up by eye
    if (track.grid !== null) {
      const beat = 60 / track.grid.bpm
      g.fillStyle = colors.current.cue
      g.globalAlpha = 0.28
      const from = Math.max(0, Math.ceil((t0 - track.grid.firstBeatSec) / beat))
      for (let b = from; track.grid.firstBeatSec + b * beat < Math.min(t0 + span, track.durationSec); b++) {
        line(track.grid.firstBeatSec + b * beat, 1)
      }
      g.globalAlpha = 1
    }
    if (s.looping) {
      g.fillStyle = colors.current.main
      g.globalAlpha = 0.22
      g.fillRect((s.loopStartSec - t0) * pxPerSec, 0, (s.loopEndSec - s.loopStartSec) * pxPerSec, h)
      g.globalAlpha = 1
    }
    cues.forEach((at, i) => {
      if (at === null) return
      g.fillStyle = colors.current.pads[i]
      const x = line(at, 2)
      if (x > -20 * dpr && x < w) g.fillRect(x, 0, 13 * dpr, 13 * dpr)
    })

    // The cue point
    const cueX = (s.cueSec - t0) * pxPerSec
    if (cueX >= 0 && cueX <= w) {
      g.fillStyle = colors.current.cue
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
    <div className={`wave ${letter}${dropping ? ' dropping' : ''}`} {...dropProps}>
      <canvas ref={canvasRef} aria-hidden="true" />
      {track === null ? <p className="wave-empty">Deck {letter.toUpperCase()} is empty</p> : null}
      {track !== null ? <div className="playhead" /> : null}
      <div className="wave-tag">{letter.toUpperCase()}</div>
    </div>
  )
}

/** The whole track at a glance. Click to jump while the deck is paused. */
export function Overview({ session, deck, track }: Props): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const playedRef = useRef<HTMLDivElement>(null)
  const letter = deck === 0 ? 'a' : 'b'

  // The waveform itself only changes with the track or the window size.
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const draw = (): void => {
      fitCanvas(canvas)
      const g = canvas.getContext('2d')
      if (g === null) return
      const w = canvas.width
      const h = canvas.height
      g.clearRect(0, 0, w, h)
      if (track === null) return
      const { min, max } = track.overview
      const mid = h / 2
      g.fillStyle = cssVar(`--${letter}`)
      g.beginPath()
      for (let x = 0; x < w; x++) {
        const from = Math.floor((x / w) * min.length)
        const to = Math.max(from + 1, Math.floor(((x + 1) / w) * min.length))
        let lo = 0
        let hi = 0
        for (let i = from; i < to && i < min.length; i++) {
          if (min[i] < lo) lo = min[i]
          if (max[i] > hi) hi = max[i]
        }
        g.rect(x, mid - hi * mid * 0.94, 1, Math.max(1, (hi - lo) * mid * 0.94))
      }
      g.fill()
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [track, letter])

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

  const jump = (ev: React.MouseEvent<HTMLDivElement>): void => {
    const s = session.engine.state[deck]
    if (track === null || s.playing) return
    const box = ev.currentTarget.getBoundingClientRect()
    session.seek(deck, ((ev.clientX - box.left) / box.width) * s.durationSec)
  }

  return (
    <div className="strip" onClick={jump}>
      <canvas ref={canvasRef} aria-hidden="true" />
      {track !== null ? (
        <>
          <div className="strip-played" ref={playedRef} />
          <div className="strip-head" ref={headRef} />
        </>
      ) : null}
    </div>
  )
}
