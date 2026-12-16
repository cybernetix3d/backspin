import { Fragment, useRef, useSyncExternalStore } from 'react'
import { ControllerPanel } from './ControllerPanel'
import { TABS, type PanelId } from './layout'
import { LibraryPanel } from './LibraryPanel'
import type { Session } from './session'

const PANELS: Record<PanelId, (props: { session: Session }) => React.JSX.Element> = {
  controller: ControllerPanel,
  library: LibraryPanel
}

/** Draws the panels of the open tab, with a bar to drag between them when there are two. */
export function Panels({ session }: { session: Session }): React.JSX.Element {
  const { layout } = session
  const { tab, split } = useSyncExternalStore(layout.subscribe, layout.getView)
  const box = useRef<HTMLElement>(null)
  const panels = TABS.find((t) => t.id === tab)?.panels ?? []

  const drag = (ev: React.PointerEvent): void => {
    if (!ev.currentTarget.hasPointerCapture(ev.pointerId) || box.current === null) return
    const r = box.current.getBoundingClientRect()
    layout.setSplit((ev.clientY - r.top) / r.height)
  }

  return (
    <main
      className="panels"
      ref={box}
      style={{ gridTemplateRows: panels.length > 1 ? `minmax(0, ${split}fr) 8px minmax(0, ${1 - split}fr)` : undefined }}
    >
      {panels.map((id, i) => {
        const Panel = PANELS[id]
        return (
          <Fragment key={id}>
            {i > 0 ? (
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
