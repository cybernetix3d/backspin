// The Auto gain key in the top bar: every track comes in at the same loudness, measured
// when it is loaded. The trim knobs still work on top of it.
import { useState } from 'react'
import type { Session } from './session'

const dB = (v: number | null): string =>
  v === null ? 'empty' : `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`

export function AutoGainButton({ session }: { session: Session }): React.JSX.Element {
  const [on, setOn] = useState(session.autoGain)
  const [, redraw] = useState(0)
  return (
    <button
      type="button"
      className={`hw c-gain${on ? ' on' : ''}`}
      aria-pressed={on}
      title={
        on
          ? `Auto gain is on: every track comes in at the same loudness. Now A ${dB(session.autoGainDb(0))}, B ${dB(session.autoGainDb(1))}`
          : 'Auto gain is off: tracks play at their own level'
      }
      onPointerEnter={() => redraw((n) => n + 1)}
      onClick={() => {
        session.setAutoGain(!on)
        setOn(!on)
      }}
    >
      <span className="led" />
      Auto gain
    </button>
  )
}
