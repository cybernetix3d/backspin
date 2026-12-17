// The Panels key in the top bar: show or hide each deck panel, lock them in place, or put
// them back as they started.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { DECK_PANELS, type DeckPanelId } from './layout'
import type { Session } from './session'

export function PanelMenu({ session }: { session: Session }): React.JSX.Element {
  const { layout } = session
  const { arrangement } = useSyncExternalStore(layout.subscribe, layout.getView)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (ev: PointerEvent): void => {
      if (!box.current?.contains(ev.target as Node)) setOpen(false)
    }
    const esc = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') setOpen(false)
    }
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', esc)
    }
  }, [open])

  return (
    <div className="panel-menu" ref={box}>
      <button
        type="button"
        className={`hw${arrangement.locked ? ' on c-master' : ''}`}
        aria-expanded={open}
        aria-haspopup="menu"
        title={arrangement.locked ? 'Panels are locked in place' : 'Show, hide and lock panels'}
        onClick={() => setOpen(!open)}
      >
        {arrangement.locked ? <span className="led" /> : null}
        Panels
      </button>
      {open ? (
        <div className="menu" role="menu">
          {(Object.keys(DECK_PANELS) as DeckPanelId[]).map((id) => {
            const showing = !arrangement.hidden.includes(id)
            return (
              <button
                type="button"
                key={id}
                role="menuitemcheckbox"
                aria-checked={showing}
                onClick={() => layout.toggleHidden(id)}
              >
                <span className="led" />
                {DECK_PANELS[id]}
              </button>
            )
          })}
          <hr />
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={arrangement.mirror}
            onClick={() => layout.setMirror(!arrangement.mirror)}
          >
            <span className="led" />
            Size both decks together
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={arrangement.locked}
            onClick={() => layout.setLocked(!arrangement.locked)}
          >
            <span className="led" />
            Lock panels in place
          </button>
          <button type="button" role="menuitem" onClick={() => layout.resetArrangement()}>
            <span className="led" style={{ visibility: 'hidden' }} />
            Put panels back as they started
          </button>
        </div>
      ) : null}
    </div>
  )
}
