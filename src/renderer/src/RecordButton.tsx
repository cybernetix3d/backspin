import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Session } from './session'

/** How long the button asks "Stop?" before it goes back to the time. */
const ASK_MS = 4000

function clock(seconds: number): string {
  const two = (n: number): string => String(n).padStart(2, '0')
  const h = Math.floor(seconds / 3600)
  const rest = `${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`
  return h > 0 ? `${h}:${rest}` : rest
}

/** Starts with one click. Stopping takes two, so a stray click cannot end a set. */
export function RecordButton({ session }: { session: Session }): React.JSX.Element {
  const { recorder } = session
  const { on, seconds, saved, problem } = useSyncExternalStore(recorder.subscribe, recorder.getView)
  const [asking, setAsking] = useState(false)

  useEffect(() => {
    if (!asking) return
    const timer = setTimeout(() => setAsking(false), ASK_MS)
    return () => clearTimeout(timer)
  }, [asking])

  const press = (): void => {
    if (!on) void recorder.start()
    else if (asking) recorder.stop()
    setAsking(on && !asking)
  }

  return (
    <>
      {problem !== null ? (
        <span className="chip warn" role="alert">
          {problem}
        </span>
      ) : saved !== null ? (
        <button
          type="button"
          className="chip show-recording"
          title={saved}
          onClick={() => void window.api.recording.show()}
        >
          Show recording
        </button>
      ) : null}
      <button
        type="button"
        className={`record${on ? ' on' : ''}`}
        aria-label={on ? 'Stop recording' : 'Record the set'}
        onClick={press}
      >
        <span className="dot" />
        {!on ? 'Record' : asking ? 'Stop recording?' : clock(seconds)}
      </button>
    </>
  )
}
