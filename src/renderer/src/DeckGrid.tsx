// The deck area: the decks, pads and mixer as panels in three columns. A panel's
// dots drag it onto another to swap them; the gaps between panels drag to resize them.
import { Fragment, useState, useSyncExternalStore } from 'react'
import type { DeckId } from '../../shared/types'
import { DeckStrip } from './DeckStrip'
import { DeckPads, DeckTransport } from './DeckSurface'
import { useDeckDrop } from './drop'
import { DECK_PANELS, type DeckPanelId } from './layout'
import { Mixer } from './Mixer'
import type { Session } from './session'

/** The gap between panels, which is also what is dragged to resize them. */
const EDGE = 10

function WholeDeck({ session, deck }: { session: Session; deck: DeckId }): React.JSX.Element {
  const view = useSyncExternalStore(session.subscribe, session.getView)
  return (
    <DeckStrip session={session} deck={deck} view={view.decks[deck]}>
      <DeckTransport session={session} deck={deck} />
    </DeckStrip>
  )
}

/** A drawn part of a deck, which takes a dropped track like the deck panel does. */
function Part({
  session,
  deck,
  label,
  children
}: {
  session: Session
  deck: DeckId
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  const { dropping, dropProps } = useDeckDrop(session, deck)
  return (
    <section
      className={`deck ${deck === 0 ? 'a' : 'b'}${dropping ? ' dropping' : ''}`}
      aria-label={label}
      {...dropProps}
    >
      {children}
    </section>
  )
}

function PanelView({ session, id }: { session: Session; id: DeckPanelId }): React.JSX.Element {
  const deck: DeckId = id.endsWith('-b') ? 1 : 0
  if (id === 'mixer') return <Mixer session={session} />
  if (id.startsWith('deck')) return <WholeDeck session={session} deck={deck} />
  return (
    <Part session={session} deck={deck} label={DECK_PANELS[id]}>
      <DeckPads session={session} deck={deck} />
    </Part>
  )
}

/** Pointer handlers that report how far the pointer has moved since it went down. */
interface Shares {
  widths: number[]
  sizes: Record<DeckPanelId, number>
}

/** Where the pointer went down on each edge being dragged, and the shares it started from. */
const pressedAt = new WeakMap<Element, { x: number; y: number; was: Shares }>()

function dragging(
  now: Shares,
  onMove: (dx: number, dy: number, was: Shares, grid: Element | null) => void
): React.HTMLAttributes<HTMLElement> {
  return {
    onPointerDown(ev) {
      if (ev.button !== 0) return
      ev.currentTarget.setPointerCapture(ev.pointerId)
      pressedAt.set(ev.currentTarget, { x: ev.clientX, y: ev.clientY, was: now })
    },
    onPointerMove(ev) {
      const at = pressedAt.get(ev.currentTarget)
      if (at === undefined || !ev.currentTarget.hasPointerCapture(ev.pointerId)) return
      onMove(ev.clientX - at.x, ev.clientY - at.y, at.was, ev.currentTarget.closest('.deck-grid'))
    },
    onPointerUp(ev) {
      pressedAt.delete(ev.currentTarget)
    }
  }
}

export function DeckGrid({ session }: { session: Session }): React.JSX.Element {
  const { layout } = session
  const { arrangement } = useSyncExternalStore(layout.subscribe, layout.getView)
  const { columns, widths, sizes, hidden, locked } = arrangement
  const [lifted, setLifted] = useState<DeckPanelId | null>(null)
  const [target, setTarget] = useState<DeckPanelId | null>(null)

  const shown = columns.map((c) => c.filter((id) => !hidden.includes(id)))
  // An empty column takes no room, and neither does the gap beside it.
  const used = shown.map((c) => c.length > 0)
  const template = shown
    .flatMap((_, i) => {
      const width = used[i] ? `minmax(0, ${widths[i]}fr)` : '0px'
      const edge = i < 2 && used[i] && used.slice(i + 1).some(Boolean) ? `${EDGE}px` : '0px'
      return i < 2 ? [width, edge] : [width]
    })
    .join(' ')

  /** Pixels per share of width, or of height in column `col`. */
  const perShare = (box: Element | null, col: number | null): number => {
    if (box === null) return 1
    if (col === null) {
      const total = widths.reduce((sum, w, i) => sum + (used[i] ? w : 0), 0)
      const gaps = used.filter(Boolean).length - 1
      return (box.clientWidth - gaps * EDGE) / total
    }
    const ids = shown[col]
    const total = ids.reduce((sum, id) => sum + sizes[id], 0)
    return (box.clientHeight - (ids.length - 1) * EDGE) / total
  }

  const columnEdge = (left: number): React.JSX.Element => {
    // The next column with something in it.
    const right = used.findIndex((u, i) => u && i > left)
    return (
      <div
        className="edge across"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the columns"
        tabIndex={0}
        onKeyDown={(ev) => {
          const step = ev.key === 'ArrowLeft' ? -0.05 : ev.key === 'ArrowRight' ? 0.05 : 0
          if (step === 0) return
          ev.stopPropagation()
          const next = [...widths]
          next[left] += step
          next[right] -= step
          layout.setWidths(next)
        }}
        {...dragging({ widths, sizes }, (dx, _, start, box) => {
          const moved = dx / perShare(box, null)
          const was = start.widths
          const next = [...was]
          // Keep the pair's total, so the other columns do not move.
          next[left] = Math.max(0.3, Math.min(was[left] + was[right] - 0.3, was[left] + moved))
          next[right] = was[left] + was[right] - next[left]
          layout.setWidths(next)
        })}
      />
    )
  }

  const rowEdge = (col: number, above: DeckPanelId, below: DeckPanelId): React.JSX.Element => (
    <div
      className="edge down"
      role="separator"
      aria-orientation="horizontal"
      aria-label={`Resize ${DECK_PANELS[above]} and ${DECK_PANELS[below]}`}
      tabIndex={0}
      onKeyDown={(ev) => {
        const step = ev.key === 'ArrowUp' ? -0.05 : ev.key === 'ArrowDown' ? 0.05 : 0
        if (step === 0) return
        ev.stopPropagation()
        layout.setSizes({ [above]: sizes[above] + step, [below]: sizes[below] - step })
      }}
      {...dragging({ widths, sizes }, (_, dy, start, box) => {
        const moved = dy / perShare(box, col)
        const was = start.sizes
        const pair = was[above] + was[below]
        const top = Math.max(0.3, Math.min(pair - 0.3, was[above] + moved))
        layout.setSizes({ [above]: top, [below]: pair - top })
      })}
    />
  )

  const slotAt = (x: number, y: number): DeckPanelId | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-panel]')
    return (el?.dataset.panel as DeckPanelId | undefined) ?? null
  }

  return (
    <div
      className={`deck-grid${locked ? ' locked' : ''}${lifted !== null ? ' moving' : ''}`}
      style={{ gridTemplateColumns: template }}
    >
      {shown.map((ids, col) => (
        <Fragment key={col}>
          <div
            className="deck-col"
            style={{
              gridTemplateRows: ids
                .map(
                  // A deck panel never shrinks past its keys and transport; the rest can.
                  (id) => `minmax(${id.startsWith('deck') ? 'min-content' : '0'}, ${sizes[id]}fr)`
                )
                .join(` ${EDGE}px `)
            }}
          >
            {ids.map((id, row) => (
              <Fragment key={id}>
                {row > 0 ? rowEdge(col, ids[row - 1], id) : null}
                <div
                  className={`slot${lifted === id ? ' lifted' : ''}${target === id ? ' target' : ''}`}
                  data-panel={id}
                >
                  <button
                    type="button"
                    className="grip"
                    aria-label={`Move ${DECK_PANELS[id]}: drag it onto another panel to swap them`}
                    title={`Drag onto another panel to swap ${DECK_PANELS[id]} with it`}
                    onPointerDown={(ev) => {
                      if (ev.button !== 0) return
                      ev.currentTarget.setPointerCapture(ev.pointerId)
                      setLifted(id)
                    }}
                    onPointerMove={(ev) => {
                      if (!ev.currentTarget.hasPointerCapture(ev.pointerId)) return
                      const over = slotAt(ev.clientX, ev.clientY)
                      setTarget(over === id ? null : over)
                    }}
                    onPointerUp={(ev) => {
                      const over = slotAt(ev.clientX, ev.clientY)
                      if (over !== null) layout.swap(id, over)
                      setLifted(null)
                      setTarget(null)
                    }}
                    onPointerCancel={() => {
                      setLifted(null)
                      setTarget(null)
                    }}
                  />
                  <PanelView session={session} id={id} />
                </div>
              </Fragment>
            ))}
          </div>
          {col < 2 ? (
            used[col] && used.slice(col + 1).some(Boolean) ? (
              columnEdge(col)
            ) : (
              <span />
            )
          ) : null}
        </Fragment>
      ))}
    </div>
  )
}
