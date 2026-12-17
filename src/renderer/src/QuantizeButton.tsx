// The Quantize key in the top bar, as in rekordbox: on, cues, loops and samples land on
// the beat. It is remembered between sessions.
import { useState } from 'react'
import type { Session } from './session'

/** Also read in session.ts, which sets Quantize as it was left. */
const QUANTIZE_KEY = 'quantize'

export function QuantizeButton({ session }: { session: Session }): React.JSX.Element {
  const [on, setOn] = useState(session.perf.quantize)
  return (
    <button
      type="button"
      className={`hw c-quantize${on ? ' on' : ''}`}
      aria-pressed={on}
      title={
        on
          ? 'Quantize is on: hot cues, memory cues, loops and samples land on the beat'
          : 'Quantize is off: hot cues, loops and samples happen exactly when pressed'
      }
      onClick={() => {
        const next = !on
        session.perf.setQuantize(next)
        localStorage.setItem(QUANTIZE_KEY, next ? 'on' : 'off')
        setOn(next)
      }}
    >
      <span className="led" />
      Quantize
    </button>
  )
}
