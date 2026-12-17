// What is on one deck: its track, tempo and time. Always on screen, whichever panel is open.
import { useRef, useState, useSyncExternalStore } from 'react'
import type { DeckId } from '../../shared/types'
import { useDeckDrop } from './drop'
import { Notice } from './Notice'
import { keyAtRate, keyName, wheelName } from '../../shared/key'
import { Cover } from './Cover'
import type { DeckView, Session } from './session'
import { formatTime, livePosition, useFrame } from './useFrame'
import { Overview } from './Waveform'

interface Props {
  session: Session
  deck: DeckId
  view: DeckView
}

export function DeckStrip({ session, deck, view }: Props): React.JSX.Element {
  const letter = deck === 0 ? 'a' : 'b'
  const track = view.track
  const { dropping, dropProps } = useDeckDrop(session, deck)
  useSyncExternalStore(session.library.subscribe, session.library.getView)
  const info = track === null ? undefined : session.library.track(track.path)
  const [playing, setPlaying] = useState(false)

  const keyRef = useRef<HTMLSpanElement>(null)
  const keyNameRef = useRef<HTMLElement>(null)
  const bpmRef = useRef<HTMLSpanElement>(null)
  const tempoRef = useRef<HTMLSpanElement>(null)
  const elapsedRef = useRef<HTMLSpanElement>(null)
  const leftRef = useRef<HTMLSpanElement>(null)
  const shown = useRef({ key: '', bpm: '', tempo: '', elapsed: '', left: '' })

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
    const key = track === null || track.key === null ? null : keyAtRate(track.key, s.rate)
    const was = shown.current
    if (was.key !== String(key) && keyRef.current !== null && keyNameRef.current !== null) {
      was.key = String(key)
      keyRef.current.textContent = key === null ? '-' : wheelName(key)
      keyNameRef.current.textContent = key === null ? 'Key' : keyName(key)
    }
    if (was.bpm !== bpm && bpmRef.current !== null) bpmRef.current.textContent = was.bpm = bpm
    if (was.tempo !== tempo && tempoRef.current !== null)
      tempoRef.current.textContent = was.tempo = tempo
    if (was.elapsed !== elapsed && elapsedRef.current !== null)
      elapsedRef.current.textContent = was.elapsed = elapsed
    if (was.left !== left && leftRef.current !== null) leftRef.current.textContent = was.left = left
  })

  const about = [info?.album, info?.genre, info?.year, info?.format ?? track?.kind]
    .filter(Boolean)
    .join(' · ')
  const status = view.loading
    ? 'Loading'
    : track === null
      ? 'Empty'
      : playing
        ? 'Playing'
        : 'Paused'

  return (
    <section
      className={`strip-card ${letter}${dropping ? ' dropping' : ''}`}
      aria-label={`Deck ${letter.toUpperCase()}`}
      {...dropProps}
    >
      <div className="deck-head">
        <Cover session={session} track={info} />
        <div className="track">
          <h2>
            {info?.title ?? track?.name ?? 'Nothing loaded'}
            {info !== undefined && info.artist !== '' ? <span>{info.artist}</span> : null}
          </h2>
          <div className="states">
            <button
              type="button"
              className="chip load"
              onClick={() => void session.pickAndLoad(deck)}
            >
              Load
            </button>
            <span className={`chip${playing ? ' on playing' : ''}`}>{status}</span>
            {view.notice === null ? (
              <span className="about">{about}</span>
            ) : (
              <Notice text={view.notice} />
            )}
          </div>
        </div>
        <div className="numbers">
          <div className="number" title="Key as it sounds at this tempo">
            <span ref={keyRef}>-</span>
            <small ref={keyNameRef}>Key</small>
          </div>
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

      <div className="strip-time">
        <span ref={elapsedRef}>0:00.0</span>
        <Overview session={session} deck={deck} track={track} />
        <span className="left" ref={leftRef}>
          -0:00.0
        </span>
      </div>
    </section>
  )
}
