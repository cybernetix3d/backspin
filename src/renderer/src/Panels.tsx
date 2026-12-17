import { Fragment, useRef, useSyncExternalStore } from 'react'
import { DeckGrid } from './DeckGrid'
import { DeckStrip } from './DeckStrip'
import { TABS, type PanelId } from './layout'
import { LibraryPanel } from './LibraryPanel'
import { deckAreaMin } from './panelSizes'
import type { Session } from './session'

/** With the library open on its own, the two decks' tracks stay in view above it. */
function Strips({ session }: { session: Session }): React.JSX.Element {
  const view = useSyncExternalStore(session.subscribe, session.getView)
  return (
    <div className="strips">
      <DeckStrip session={session} deck={0} view={view.decks[0]} />
      <DeckStrip session={session} deck={1} view={view.decks[1]} />
    </div>
  )
}

const PANELS: Record<PanelId, (props: { session: Session }) => React.JSX.Element> = {
  controller: DeckGrid,
  strips: Strips,
  library: LibraryPanel
}

/** Draws the areas of the open tab, with a bar to drag between the decks and the library. */
export function Panels({ session }: { session: Session }): React.JSX.Element {
  const { layout } = session
  const { tab, split, arrangement } = useSyncExternalStore(layout.subscribe, layout.getView)
  const box = useRef<HTMLElement>(null)
  const panels = TABS.find((t) => t.id === tab)?.panels ?? []
  const resizable = panels.length > 1 && panels[0] === 'controller'
  const rows = resizable
    ? // The decks never squash below what their controls need; the library gives way.
      `minmax(${deckAreaMin(arrangement)}px, ${split}fr) 8px minmax(140px, ${1 - split}fr)`
    : panels.length > 1
      ? 'auto minmax(0, 1fr)'
      : undefined

  const drag = (ev: React.PointerEvent): void => {
    if (!ev.currentTarget.hasPointerCapture(ev.pointerId) || box.current === null) return
    const r = box.current.getBoundingClientRect()
    layout.setSplit((ev.clientY - r.top) / r.height)
  }

  return (
    <main className="panels" ref={box} style={{ gridTemplateRows: rows }}>
      {panels.map((id, i) => {
        const Panel = PANELS[id]
        return (
          <Fragment key={id}>
            {i > 0 && resizable ? (
              <div
                className="divider-bar"
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize the panels"
                aria-valuenow={Math.round(split * 100)}
                tabIndex={0}
                onPointerDown={(ev) => ev.currentTarget.setPointerCapture(ev.pointerId)}
                onPointerMove={drag}
                onKeyDown={(ev) => {
                  const step = ev.key === 'ArrowUp' ? -0.03 : ev.key === 'ArrowDown' ? 0.03 : 0
                  if (step === 0) return
                  ev.stopPropagation()
                  layout.setSplit(split + step)
                }}
              />
            ) : null}
            <Panel session={session} />
          </Fragment>
        )
      })}
    </main>
  )
}
