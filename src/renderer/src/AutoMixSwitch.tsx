// The auto mix switch in Up next, and the chip in the top bar that shows it in every view.
import { useState, useSyncExternalStore } from 'react'
import { fileName } from '../../shared/library'
import type { AutoMixView } from './autoMix'
import { autoMixText } from './autoMixText'
import type { Session } from './session'
import { useFrame } from './useFrame'

type Props = { session: Session }

function useAutoMix(session: Session): { view: AutoMixView; text: string; next: string | null } {
  const { autoMix, queue, library } = session
  const view = useSyncExternalStore(autoMix.subscribe, autoMix.getView)
  const { paths } = useSyncExternalStore(queue.subscribe, queue.getView)
  const [seconds, setSeconds] = useState<number | null>(null)
  useFrame(() => {
    const left = autoMix.countdown()
    const whole = left === null ? null : Math.ceil(left)
    if (whole !== seconds) setSeconds(whole)
  })
  const [path] = paths
  return {
    view,
    text: autoMixText(view, seconds, path !== undefined),
    next: path === undefined ? null : (library.track(path)?.title ?? fileName(path))
  }
}

export function AutoMixSwitch({ session }: Props): React.JSX.Element {
  const { autoMix, queue } = session
  const { view, text } = useAutoMix(session)
  const { paths } = useSyncExternalStore(queue.subscribe, queue.getView)
  const [playing, setPlaying] = useState(false)
  useFrame(() => {
    const now = session.engine.state.some((d) => d.playing)
    if (now !== playing) setPlaying(now)
  })
  const idle = !view.on && !playing && paths.length === 0
  return (
    <>
      <button
        type="button"
        className="auto-mix"
        aria-pressed={view.on}
        disabled={idle}
        title={
          view.on
            ? 'Turn auto mix off. A blend that has started is finished first'
            : idle
              ? 'Add tracks to Up next first'
              : 'Beat match and blend the tracks below, swapping between decks A and B'
        }
        onClick={() => autoMix.turn(!view.on)}
      >
        <i />
        Auto mix <span>A ⇄ B</span>
      </button>
      {view.phase !== 'off' && (
        <p className="auto-mix-now" role="status">
          {text}
          {view.phase === 'yours' && (
            <small>Auto mix carries on when one deck has played alone for 8 seconds</small>
          )}
        </p>
      )}
    </>
  )
}

export function AutoMixChip({ session }: Props): React.JSX.Element | null {
  const { view, text, next } = useAutoMix(session)
  if (view.phase === 'off') return null
  return (
    <button
      type="button"
      className="chip auto-mix-chip"
      title={
        'Auto mix is on.' + (next === null ? '' : ' Next: ' + next + '.') + ' Click to open Up next'
      }
      onClick={() => {
        session.layout.setLibraryShown(true)
        session.queue.show(true)
      }}
    >
      <span className="dot" />
      <span>{text}</span>
      {next !== null && <b>Next: {next}</b>}
    </button>
  )
}
