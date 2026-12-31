import { useMemo, useState, useSyncExternalStore } from 'react'
import { fileName } from '../../shared/library'
import { wheelName } from '../../shared/key'
import { AutoMixSwitch } from './AutoMixSwitch'
import { Cover } from './Cover'
import { TRACK_MIME, TRACKS_MIME } from './drop'
import { lengthText } from './libraryText'
import { suggestions } from './playQueue'
import { HelpLink } from './Help'
import type { Session } from './session'
import { useFrame } from './useFrame'
import { soundingKey } from './deckKeys'

type Props = { session: Session }

export function QueueButton({ session }: Props): React.JSX.Element {
  const { queue } = session
  const { paths, open, continuous, deck } = useSyncExternalStore(queue.subscribe, queue.getView)
  const { on } = useSyncExternalStore(session.autoMix.subscribe, session.autoMix.getView)
  return (
    <button
      type="button"
      className="queue-toggle"
      aria-expanded={open}
      title="Open Up Next. N queues the selection, Shift+N plays it next"
      onClick={() => queue.show(!open)}
    >
      <svg viewBox="0 0 18 18" aria-hidden="true">
        <path d="M1 4h16M1 9h9M1 14h9" fill="none" stroke="currentColor" strokeWidth="1.7" />
        <path d="m12 8 6 4-6 4z" fill="currentColor" />
      </svg>
      Up next <b>{paths.length}</b>
      {continuous && <strong>Auto {'AB'[deck]}</strong>}
      {on && <strong>Auto mix</strong>}
    </button>
  )
}

export function UpNext({ session }: Props): React.JSX.Element {
  const { queue, library } = session
  const { paths, deck, continuous, pending, notice } = useSyncExternalStore(
    queue.subscribe,
    queue.getView
  )
  const { on: mixing } = useSyncExternalStore(session.autoMix.subscribe, session.autoMix.getView)
  const { rows, playedSince, picked } = useSyncExternalStore(library.subscribe, library.getView)
  const { decks } = useSyncExternalStore(session.subscribe, session.getView)
  const [playing, setPlaying] = useState(false)
  const [bpm, setBpm] = useState<number | null>(null)
  const [key, setKey] = useState<number | null>(null)
  const [over, setOver] = useState(false)
  const loaded = decks[deck].track
  useFrame(() => {
    const s = session.engine.state[deck]
    const tempo = loaded?.grid ? Math.round(loaded.grid.bpm * s.rate * 10) / 10 : null
    const pitch = loaded?.key == null ? null : soundingKey(loaded.key, s)
    if (tempo !== bpm) setBpm(tempo)
    if (pitch !== key) setKey(pitch)
    if (playing !== s.playing) setPlaying(s.playing)
  })
  const tail = library.track(paths.at(-1) ?? '')
  const matches = useMemo(() => {
    const skip = new Set(paths)
    for (const d of decks) if (d.track) skip.add(d.track.path)
    return suggestions(rows, tail ?? { bpm, key }, skip, playedSince)
  }, [rows, tail, paths, decks, bpm, key, playedSince])
  const letter = 'AB'[deck]
  const seconds = paths.reduce((sum, path) => sum + (library.track(path)?.durationSec ?? 0), 0)
  const reference = tail?.title ?? 'deck ' + letter
  return (
    <aside
      className={'up-next' + (over ? ' over' : '')}
      aria-label="Up next"
      onDragOver={(ev) => {
        if (!ev.dataTransfer.types.includes(TRACKS_MIME)) return
        ev.preventDefault()
        ev.dataTransfer.dropEffect = 'copy'
        setOver(true)
      }}
      onDragLeave={(ev) => {
        if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(ev) => {
        setOver(false)
        if (!ev.dataTransfer.types.includes(TRACKS_MIME)) return
        ev.preventDefault()
        ev.stopPropagation()
        try {
          const paths: unknown = JSON.parse(ev.dataTransfer.getData(TRACKS_MIME))
          if (Array.isArray(paths))
            session.enqueue(paths.filter((p): p is string => typeof p === 'string'))
        } catch {
          /* Ignore invalid drops. */
        }
      }}
    >
      <header>
        <h2>Up next</h2>
        <span>
          {paths.length} {paths.length === 1 ? 'track' : 'tracks'}
          {seconds > 0 ? ' · ' + lengthText(seconds) : ''}
        </span>
        <HelpLink
          about="Up next"
          to={{ topic: 'library', section: 'Up next and continuous play' }}
        />
        <button
          type="button"
          className="dismiss"
          aria-label="Close Up next"
          onClick={() => queue.show(false)}
        >
          ×
        </button>
      </header>
      <div className="queue-controls">
        <div className="queue-deck" role="group" aria-label="Queue deck">
          {([0, 1] as const).map((d) => (
            <button
              type="button"
              key={d}
              aria-label={'Use deck ' + 'AB'[d]}
              aria-pressed={deck === d}
              disabled={mixing}
              onClick={() => queue.select(d)}
            >
              {'AB'[d]}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="continuous"
          aria-pressed={continuous}
          title={
            'At the end of each track on deck ' +
            letter +
            ', play the next one here. Stop when empty.'
          }
          onClick={() => queue.enable(!continuous)}
        >
          <i />
          Continuous play
        </button>
        <button
          type="button"
          className="queue-start"
          disabled={mixing || pending || playing || !paths.length || decks[deck].loading}
          title={
            mixing
              ? 'Auto mix starts the tracks'
              : playing
                ? 'Stop deck ' + letter + ' to start a different track'
                : 'Load and play the first queued track on deck ' + letter
          }
          onClick={() => void queue.play()}
        >
          ▶ {pending ? 'Loading' : 'Play ' + letter}
        </button>
        <AutoMixSwitch session={session} />
      </div>
      <div className="queue-body">
        {notice && (
          <p role="status" className="queue-note">
            {notice}
          </p>
        )}
        {paths.length === 0 ? (
          <div className="queue-empty">
            <strong>
              {continuous ? 'Waiting for the next track on ' + letter : 'Build your running order'}
            </strong>
            <p>
              Drop tracks here or press <kbd>N</kbd> to add the selection.
            </p>
          </div>
        ) : (
          <ol>
            {paths.map((path, i) => {
              const t = library.track(path)
              const name = t?.title ?? fileName(path)
              return (
                <li
                  key={path}
                  draggable
                  onDragStart={(ev) => ev.dataTransfer.setData(TRACK_MIME, path)}
                >
                  <b>{i + 1}</b>
                  <Cover session={session} track={t} />
                  <span className="queue-title" title={name}>
                    {name}
                    <small>
                      {[
                        t?.artist,
                        t?.bpm?.toFixed(1),
                        t?.key != null ? wheelName(t.key) : '',
                        lengthText(t?.durationSec ?? null)
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  <button
                    type="button"
                    aria-label={'Move ' + name + ' up'}
                    disabled={!i}
                    onClick={() => queue.move(i, i - 1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={'Move ' + name + ' down'}
                    disabled={i === paths.length - 1}
                    onClick={() => queue.move(i, i + 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    aria-label={'Remove ' + name + ' from queue'}
                    onClick={() => queue.remove(path)}
                  >
                    ×
                  </button>
                </li>
              )
            })}
          </ol>
        )}
        <div className="queue-actions">
          <button
            type="button"
            disabled={!picked.length}
            title="Add selected tracks (N)"
            onClick={() => session.queueSelection()}
          >
            + Selection
          </button>
          <button
            type="button"
            disabled={!rows.length}
            title="Queue the current filtered list in display order"
            onClick={() => session.enqueue(rows.map((t) => t.path))}
          >
            + List
          </button>
          {paths.length > 0 && (
            <button type="button" onClick={() => queue.clear()}>
              Clear queue
            </button>
          )}
        </div>
        {matches.length > 0 && (
          <section className="matches">
            <h3 title={reference}>After {reference}</h3>
            {matches.map(({ track, keyMatch, delta, scale }) => (
              <button
                key={track.path}
                type="button"
                onClick={() => session.enqueue([track.path])}
                title={'Add ' + track.title + ' to the queue'}
              >
                <Cover session={session} track={track} />
                <span className="queue-title">
                  {track.title}
                  <small>
                    {keyMatch && <em>Key match · </em>}
                    {track.key !== null ? wheelName(track.key) + ' · ' : ''}
                    {scale === 2 ? '2× ' : scale === 0.5 ? '½× ' : ''}
                    {delta > 0 ? '+' : ''}
                    {delta.toFixed(1)} BPM
                  </small>
                </span>
                <b>+</b>
              </button>
            ))}
          </section>
        )}
      </div>
    </aside>
  )
}
