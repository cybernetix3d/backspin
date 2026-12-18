// What is on one deck: its track, tempo and time. Drawn as a whole deck panel (Full decks), a
// slim one (Performance), or a single line (Browse and Waves).
import { useRef, useState, useSyncExternalStore } from 'react'
import type { DeckId } from '../../shared/types'
import { buildCountdown } from './buildText'
import { useDeckDrop } from './drop'
import { Notice } from './Notice'
import { keyAtRate, keyName, wheelHour, wheelName } from '../../shared/key'
import { keyHue } from './palette'
import { Cover } from './Cover'
import { CueList } from './CueList'
import type { DeckView, Session } from './session'
import { formatTime, livePosition, useFrame } from './useFrame'
import { Overview } from './Waveform'

/** Beats to move the grid by, what the key says, and what it does. */
const GRID_MOVES: [number, string, string][] = [
  [-1, '1', 'Grid one beat earlier: the bar starts a beat sooner'],
  [-0.5, '½', 'Grid half a beat earlier'],
  [0.5, '½', 'Grid half a beat later'],
  [1, '1', 'Grid one beat later: the bar starts a beat later']
]

const Earlier = (): React.JSX.Element => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="M8 2 4 6l4 4" />
  </svg>
)
const Later = (): React.JSX.Element => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="m4 2 4 4-4 4" />
  </svg>
)

interface Props {
  session: Session
  deck: DeckId
  view: DeckView
  size: 'whole' | 'compact' | 'line'
  /** The deck's drawn controls: under the overview, beside the sync keys when compact. */
  children?: React.ReactNode
}

export function DeckStrip({ session, deck, view, size, children }: Props): React.JSX.Element {
  const letter = deck === 0 ? 'a' : 'b'
  const track = view.track
  const { dropping, dropProps } = useDeckDrop(session, deck)
  useSyncExternalStore(session.library.subscribe, session.library.getView)
  const info = track === null ? undefined : session.library.track(track.path)
  const [playing, setPlaying] = useState(false)
  const [synced, setSynced] = useState(false)
  const [master, setMaster] = useState(false)
  const [keyLock, setKeyLock] = useState(false)
  /** The BPM being typed, or null when the BPM is just shown. */
  const [typing, setTyping] = useState<string | null>(null)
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
    if (perf.decks[deck].keyLock !== keyLock) setKeyLock(perf.decks[deck].keyLock)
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
      // The key wears its wheel colour, as in the library.
      const box = keyRef.current.parentElement
      if (box !== null) {
        box.classList.toggle('tinted', key !== null)
        if (key !== null) box.style.setProperty('--h', String(keyHue(wheelHour(key))))
      }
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
  const status = view.loading ? 'Loading' : track === null ? null : playing ? 'Playing' : 'Paused'
  const whole = size === 'whole'
  const artist = info !== undefined && info.artist !== '' ? info.artist : null

  const syncKeys = (
    <>
      <button
        type="button"
        className={`hw c-sync${synced ? ' on' : ''}`}
        aria-pressed={synced}
        title={
          master
            ? 'Beat Sync. This deck is master: the other follows it'
            : 'Beat Sync: follow the master deck'
        }
        onClick={() => perf.toggleSync(deck)}
      >
        <span className="led" />
        {whole ? 'Beat sync' : 'Sync'}
      </button>
      <button
        type="button"
        className={`hw c-master${master ? ' on' : ''}`}
        aria-pressed={master}
        title="Master: the deck a synced deck follows"
        onClick={() => perf.setMaster(deck)}
      >
        <span className="led" />
        Master
      </button>
      <button
        type="button"
        className={`hw c-key${keyLock ? ' on' : ''}`}
        aria-pressed={keyLock}
        title="Key lock: change the tempo without the key changing (rekordbox's Master Tempo)"
        onClick={() => perf.toggleKeyLock(deck)}
      >
        <span className="led" />
        {whole ? 'Key lock' : 'Key'}
      </button>
    </>
  )
  const flags = (
    <>
      <span className="hw small c-build build-count" ref={buildRef} hidden />
      {view.notice === null ? null : <Notice text={view.notice} />}
    </>
  )

  return (
    <section
      className={`strip-card ${letter}${dropping ? ' dropping' : ''} ${size}`}
      aria-label={`Deck ${letter.toUpperCase()}`}
      {...dropProps}
    >
      <div className="deck-head">
        <Cover session={session} track={info} />
        <div className="track">
          <h2>{info?.title ?? track?.name ?? 'Nothing loaded'}</h2>
          <p className="about">
            {artist}
            {artist !== null && about !== '' ? (
              <span> · {about}</span>
            ) : about !== '' ? (
              <span>{about}</span>
            ) : null}
          </p>
        </div>
        <div className="numbers">
          <div className="number key-number" title="Key as it sounds at this tempo">
            <span ref={keyRef}>-</span>
            <small ref={keyNameRef}>Key</small>
          </div>
          {typing === null ? (
            <button
              type="button"
              className="number bpm-number"
              title={
                track?.grid == null
                  ? 'BPM. Type a tempo once the track has a beat grid'
                  : synced && !master
                    ? 'BPM. Click to type a tempo: this deck follows the master, so the master changes'
                    : 'BPM. Click to type the tempo to play at'
              }
              disabled={track?.grid == null}
              onClick={() => {
                const now = perf.bpm(deck)
                setTyping(now === null ? '' : now.toFixed(1))
              }}
            >
              <span ref={bpmRef}>-</span>
              <small>BPM</small>
            </button>
          ) : (
            <form
              className="number bpm-number typing"
              onSubmit={(ev) => {
                ev.preventDefault()
                const bpm = Number(typing.replace(',', '.'))
                if (bpm >= 20 && bpm <= 400) perf.setBpm(deck, bpm)
                setTyping(null)
              }}
            >
              <input
                aria-label={`Play deck ${letter.toUpperCase()} at this BPM`}
                inputMode="decimal"
                value={typing}
                autoFocus
                onFocus={(ev) => ev.currentTarget.select()}
                onChange={(ev) => setTyping(ev.currentTarget.value)}
                onBlur={() => setTyping(null)}
                onKeyDown={(ev) => {
                  ev.stopPropagation()
                  if (ev.key === 'Escape') setTyping(null)
                }}
              />
              <small>Enter to play at</small>
            </form>
          )}
          <div className="number">
            <span ref={tempoRef}>0.00</span>
            <small>%</small>
          </div>
        </div>
      </div>

      {whole ? (
        <div className="states">
          <span className={`state${playing ? ' playing' : ''}`} aria-live="polite">
            {status === null ? null : (
              <svg viewBox="0 0 9 10" aria-hidden="true">
                <path d={playing ? 'M0 0 9 5 0 10z' : 'M1 0h2.5v10H1zM5.5 0H8v10H5.5z'} />
              </svg>
            )}
            <span className="word">{status}</span>
          </span>
          {syncKeys}
          {flags}
          <span className="spacer" />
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
            <span className="housing-label">Beat grid</span>
            <span className="housing">
              {GRID_MOVES.map(([beats, text, label]) => (
                <button
                  type="button"
                  key={beats}
                  className={`hw${track?.gridShifted === true ? ' on' : ''}`}
                  aria-label={label}
                  title={label}
                  disabled={track?.grid == null}
                  onClick={() => perf.shiftGrid(deck, beats)}
                >
                  {beats < 0 ? <Earlier /> : null}
                  {text}
                  {beats > 0 ? <Later /> : null}
                </button>
              ))}
            </span>
          </span>
          <CueList session={session} deck={deck} loaded={track !== null} />
          <button
            type="button"
            className="hw"
            title="Load a track from a file onto this deck"
            onClick={() => void session.pickAndLoad(deck)}
          >
            Load
          </button>
        </div>
      ) : (
        flags
      )}

      <div className="strip-time">
        <span ref={elapsedRef}>0:00.0</span>
        <Overview session={session} deck={deck} track={track} />
        <span className="left" ref={leftRef}>
          -0:00.0
        </span>
      </div>
      {whole ? (
        children
      ) : (
        <div className="deck-tools">
          {children}
          <div className="sync-keys">{syncKeys}</div>
        </div>
      )}
    </section>
  )
}
