// What is on one deck: its track, tempo and time. Always on screen, whichever panel is open.
import { useRef, useState, useSyncExternalStore } from 'react'
import type { DeckId } from '../../shared/types'
import { buildCountdown } from './buildText'
import { useDeckDrop } from './drop'
import { Notice } from './Notice'
import { keyAtRate, keyName, wheelName } from '../../shared/key'
import { Cover } from './Cover'
import type { DeckView, Session } from './session'
import { formatTime, livePosition, useFrame } from './useFrame'
import { Overview } from './Waveform'

/** Beats to move the grid by, what the button says, and what it does. */
const GRID_MOVES: [number, string, string][] = [
  [-1, '◀1', 'Grid one beat earlier: the bar starts a beat sooner'],
  [-0.5, '◀½', 'Grid half a beat earlier'],
  [0.5, '½▶', 'Grid half a beat later'],
  [1, '1▶', 'Grid one beat later: the bar starts a beat later']
]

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
  const [synced, setSynced] = useState(false)
  const [master, setMaster] = useState(false)
  const perf = session.perf

  const keyRef = useRef<HTMLSpanElement>(null)
  const keyNameRef = useRef<HTMLElement>(null)
  const bpmRef = useRef<HTMLSpanElement>(null)
  const tempoRef = useRef<HTMLSpanElement>(null)
  const elapsedRef = useRef<HTMLSpanElement>(null)
  const leftRef = useRef<HTMLSpanElement>(null)
  const buildRef = useRef<HTMLSpanElement>(null)
  const shown = useRef({
    key: '',
    bpm: '',
    tempo: '',
    elapsed: '',
    left: '',
    build: '',
    building: false
  })

  // Numbers change every frame, so they are written straight to the page.
  useFrame((now) => {
    const s = session.engine.state[deck]
    if (s.playing !== playing) setPlaying(s.playing)
    if (perf.decks[deck].synced !== synced) setSynced(perf.decks[deck].synced)
    if ((perf.master === deck) !== master) setMaster(perf.master === deck)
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
    const view = perf.builds.view(deck)
    const build = track?.grid == null ? '' : (buildCountdown(view, pos, track.grid.bpm) ?? '')
    // Lit once the build plays, as its pad is: that can happen with the text unchanged.
    if ((was.build !== build || was.building !== view.building) && buildRef.current !== null) {
      buildRef.current.textContent = was.build = build
      buildRef.current.hidden = build === ''
      buildRef.current.classList.toggle('on', (was.building = view.building))
    }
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
            <button
              type="button"
              className={`chip toggle c-sync${synced ? ' on' : ''}`}
              aria-pressed={synced}
              title={
                master
                  ? 'Beat Sync. This deck is master: the other follows it'
                  : 'Beat Sync: follow the master deck'
              }
              onClick={() => perf.toggleSync(deck)}
            >
              Beat Sync
            </button>
            <button
              type="button"
              className={`chip toggle c-master${master ? ' on' : ''}`}
              aria-pressed={master}
              title="Master: the deck a synced deck follows"
              onClick={() => perf.setMaster(deck)}
            >
              Master
            </button>
            <span
              className={`grid-shift c-grid${track?.gridShifted === true ? ' moved' : ''}`}
              role="group"
              aria-label="Move the beat grid"
              title={
                track?.gridShifted === true
                  ? 'Beat grid moved by hand for this track'
                  : 'Move the beat grid and its red bar markers. Kept for this track.'
              }
            >
              <small>Grid</small>
              {GRID_MOVES.map(([beats, text, label]) => (
                <button
                  type="button"
                  key={beats}
                  className="chip toggle"
                  aria-label={label}
                  title={label}
                  disabled={track?.grid == null}
                  onClick={() => perf.shiftGrid(deck, beats)}
                >
                  {text}
                </button>
              ))}
            </span>
            <span className="chip build-count c-build" ref={buildRef} hidden />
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
