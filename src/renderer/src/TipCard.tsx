// One tip in the corner of the library. It waits until the decks have been still for a moment,
// and goes away as soon as one plays or a recording starts, so it is never in the way of a set.
import { useRef, useState, useSyncExternalStore } from 'react'
import { openHelp } from './helpOpen'
import type { Session } from './session'
import { tipStore, type Moment } from './tips'
import { useFrame } from './useFrame'
import './styles/tips.css'

const STILL_MS = 2500

export function TipCard({ session }: { session: Session }): React.JSX.Element | null {
  const { library, recorder, engine } = session
  useSyncExternalStore(tipStore.subscribe, tipStore.getVersion)
  const view = useSyncExternalStore(session.subscribe, session.getView)
  const { folders, total, scanning } = useSyncExternalStore(library.subscribe, library.getView)
  const { on: recording } = useSyncExternalStore(recorder.subscribe, recorder.getView)
  const [still, setStill] = useState(false)
  const since = useRef<number | null>(null)
  useFrame((now) => {
    if (recording || engine.state.some((s) => s.playing || s.scratching)) since.current = null
    else since.current ??= now
    const next = since.current !== null && now - since.current >= STILL_MS
    if (next !== still) setStill(next)
  })

  const loaded = view.decks.filter((d) => d.track !== null).length
  const moment: Moment =
    loaded === 2
      ? 'both'
      : loaded === 1
        ? 'loaded'
        : folders.length === 0 && total === 0 && !scanning
          ? 'empty'
          : 'library'
  const tip = still ? tipStore.pick(moment, view.controllerConnected) : null
  if (tip === null) return null

  return (
    <aside className="tip" aria-label="Tip">
      <p role="status">
        <b>Tip</b>
        {tip.text}
        {tip.keys === undefined ? null : <kbd>{tip.keys}</kbd>}
      </p>
      <div>
        <button type="button" onClick={() => openHelp(tip.help)}>
          Show me how
        </button>
        <button type="button" onClick={() => tipStore.next(tip)}>
          Next tip
        </button>
        <button
          type="button"
          title="You can turn them on again in Help"
          onClick={() => tipStore.turn(false)}
        >
          Turn tips off
        </button>
      </div>
      <button
        type="button"
        className="dismiss"
        aria-label="Close this tip"
        onClick={() => tipStore.close(tip)}
      >
        ×
      </button>
    </aside>
  )
}
