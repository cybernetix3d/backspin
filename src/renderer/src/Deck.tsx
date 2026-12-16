import { useRef, useState } from 'react'
import type { DeckId } from '../../shared/types'
import { DeckSurface } from './DeckSurface'
import { Notice } from './Notice'
import type { DeckView, Session } from './session'
import { formatTime, livePosition, useFrame } from './useFrame'
import { Overview } from './Waveform'

interface Props {
  session: Session
  deck: DeckId
  view: DeckView
}

export function Deck({ session, deck, view }: Props): React.JSX.Element {
  const letter = deck === 0 ? 'a' : 'b'
  const track = view.track
  const [dropping, setDropping] = useState(false)
  const [playing, setPlaying] = useState(false)

  const bpmRef = useRef<HTMLSpanElement>(null)
  const tempoRef = useRef<HTMLSpanElement>(null)
  const elapsedRef = useRef<HTMLSpanElement>(null)
  const leftRef = useRef<HTMLSpanElement>(null)
  const shown = useRef({ bpm: '', tempo: '', elapsed: '', left: '' })

  // Numbers change every frame, so they are written straight to the page.
  useFrame((now) => {
    const s = session.engine.state[deck]
    if (s.playing !== playing) setPlaying(s.playing)
    const pos = track === null ? 0 : livePosition(s, session.engine.stateAt, now)
    const percent = (s.rate - 1) * 100
    const tempo = `${percent > 0.004 ? '+' : percent < -0.004 ? '-' : ''}${Math.abs(percent).toFixed(2)}`
    const elapsed = formatTime(pos)
    const left = `-${formatTime((track === null ? 0 : s.durationSec) - pos)}`
    const real = session.perf.bpm(deck)
    const bpm = real === null ? '-' : real.toFixed(2)
    const was = shown.current
    if (was.bpm !== bpm && bpmRef.current !== null) bpmRef.current.textContent = was.bpm = bpm
    if (was.tempo !== tempo && tempoRef.current !== null) tempoRef.current.textContent = was.tempo = tempo
    if (was.elapsed !== elapsed && elapsedRef.current !== null) elapsedRef.current.textContent = was.elapsed = elapsed
    if (was.left !== left && leftRef.current !== null) leftRef.current.textContent = was.left = left
  })

  const onDrop = (ev: React.DragEvent): void => {
    ev.preventDefault()
    setDropping(false)
    const file = ev.dataTransfer.files[0]
    if (file !== undefined) void session.loadPath(deck, window.api.pathForFile(file))
  }

  const status = view.loading ? 'Loading' : track === null ? 'Empty' : playing ? 'Playing' : 'Paused'

  return (
    <section
      className={`deck ${letter}${dropping ? ' dropping' : ''}`}
      aria-label={`Deck ${letter.toUpperCase()}`}
      onDragOver={(ev) => {
        ev.preventDefault()
        setDropping(true)
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={onDrop}
    >
      <div className="deck-head">
        <div className="track">
          <h2>{track?.name ?? 'Nothing loaded'}</h2>
          <div className="states">
            <button type="button" className="chip load" onClick={() => void session.pickAndLoad(deck)}>
              Load
            </button>
            <span className={`chip${playing ? ' on' : ''}`}>{status}</span>
            <Notice text={view.notice} />
          </div>
        </div>
        <div className="numbers">
          <div className="number">
            <span ref={bpmRef}>-</span>
            <small>BPM</small>
          </div>
          <div className="number">
            <span ref={tempoRef}>0.00</span>
            <small>%</small>
          </div>
        </div>
      </div>

      <div className="overview">
        <span ref={elapsedRef}>0:00.0</span>
        <Overview session={session} deck={deck} track={track} />
        <span className="left" ref={leftRef}>
          -0:00.0
        </span>
      </div>

      <DeckSurface session={session} deck={deck} />
    </section>
  )
}
