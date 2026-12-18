// The views, at the left of the top bar. Ctrl or Cmd with 1 to 4 picks one too.
import { useEffect, useSyncExternalStore } from 'react'
import { VIEWS, type ViewId } from './layout'
import type { Session } from './session'

/** A small drawing of each view: waveforms, decks and list, as they share the screen. */
const PICTURES: Record<ViewId, string> = {
  performance: 'M1 2.5h14 M1 5.5h6v3H1z M9 5.5h6v3H9z M1 11.5h14 M1 14h14',
  browse: 'M1 2.5h14 M1 5.5h14 M1 8.5h14 M1 11.5h14 M1 14h14',
  waves: 'M1 5v2 M3.3 2v8 M5.7 4v4 M8 1.5v9 M10.3 4v4 M12.7 2v8 M15 5v2 M1 14h14',
  full: 'M1 2h4.2v12H1z M7 2h2v12H7z M10.8 2H15v12h-4.2z'
}

export function ViewSwitch({ session }: { session: Session }): React.JSX.Element {
  const { mode } = useSyncExternalStore(session.layout.subscribe, session.layout.getView)

  useEffect(() => {
    const onKey = (ev: KeyboardEvent): void => {
      const wanted = VIEWS[Number(ev.key) - 1]
      if (!(ev.metaKey || ev.ctrlKey) || wanted === undefined) return
      ev.preventDefault()
      session.layout.show(wanted.id)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [session])

  return (
    <nav className="tabs" aria-label="Views">
      {VIEWS.map((v, i) => (
        <button
          type="button"
          key={v.id}
          aria-label={v.label}
          aria-current={v.id === mode}
          title={`${v.label}: ${v.hint} (Ctrl or Cmd+${i + 1})`}
          onClick={() => session.layout.show(v.id)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d={PICTURES[v.id]} />
          </svg>
          <span>{v.label}</span>
        </button>
      ))}
    </nav>
  )
}
