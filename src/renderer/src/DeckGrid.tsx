// The deck area: the decks, pads and mixer as panels in three columns. A panel's
// dots drag it onto another to swap them; the gaps between panels drag to resize them.
// Each deck's tempo fader runs the full height of its column, on the side by the mixer.
import { Fragment, useState, useSyncExternalStore } from 'react'
import type { DeckId } from '../../shared/types'
import { DeckStrip } from './DeckStrip'
import { DeckPads, DeckTempo, DeckTransport } from './DeckSurface'
import { useDeckDrop } from './drop'
import { DECK_PANELS, type DeckPanelId } from './layout'
import { Mixer } from './Mixer'
import { TEMPO_W } from './panelFit'
import { EDGE, MIN_H, MIN_W } from './panelSizes'
import type { Session } from './session'

/** The gap between a tempo strip and the panels beside it. */
const STRIP_GAP = 8

const isDeck = (id: DeckPanelId): boolean => id.startsWith('deck')
const deckOf = (id: DeckPanelId): DeckId => (id.endsWith('-b') ? 1 : 0)

/** Which side of a column a deck's tempo strip goes on: the side facing the middle. */
function stripSide(col: number, id: DeckPanelId): 'left' | 'right' {
  if (col === 0) return 'right'
  if (col === 2) return 'left'
  return deckOf(id) === 0 ? 'left' : 'right'
}

function TempoStrip({ session, deck }: { session: Session; deck: DeckId }): React.JSX.Element {
  return (
    <div className="tempo-panel">
      <DeckTempo session={session} deck={deck} />
    </div>
  )
}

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
  const deck = deckOf(id)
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
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null)

  const shown = columns.map((c) => c.filter((id) => !hidden.includes(id)))
  // An empty column takes no room, and neither does the gap beside it.
  const used = shown.map((c) => c.length > 0)
  const strips = shown.map((ids, col) =>
    ids.filter(isDeck).map((id) => ({ id, side: stripSide(col, id) }))
  )
  /** The least width column `col` can have, tempo strips included. */
  const minWidth = (col: number): number =>
    Math.max(0, ...shown[col].map((id) => MIN_W[id])) + strips[col].length * (TEMPO_W + STRIP_GAP)
  const template = shown
    .flatMap((_, i) => {
      const width = used[i] ? `minmax(${minWidth(i)}px, ${widths[i]}fr)` : '0px'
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
          layout.setWidths(next, right === 2 && left === 1 ? 2 : 0)
        }}
        {...dragging({ widths, sizes }, (dx, _, start, box) => {
          const moved = dx / perShare(box, null)
          const was = start.widths
          const next = [...was]
          // Keep the pair's total, so the other columns do not move, and stop where either
          // column would be too small for its controls.
          const px = perShare(box, null)
          const lo = Math.max(0.3, minWidth(left) / px)
          const hi = was[left] + was[right] - Math.max(0.3, minWidth(right) / px)
          next[left] = Math.max(lo, Math.min(hi, was[left] + moved))
          next[right] = was[left] + was[right] - next[left]
          layout.setWidths(next, right === 2 && left === 1 ? 2 : 0)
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
        const px = perShare(box, col)
        const moved = dy / px
        const was = start.sizes
        const pair = was[above] + was[below]
        const lo = Math.max(0.3, MIN_H[above] / px)
        const hi = pair - Math.max(0.3, MIN_H[below] / px)
        const top = Math.max(lo, Math.min(hi, was[above] + moved))
        layout.setSizes({ [above]: top, [below]: pair - top })
      })}
    />
  )

  const endMove = (): void => {
    setLifted(null)
    setTarget(null)
    setPointer(null)
  }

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
          <div className="deck-col-wrap">
            {strips[col]
              .filter((s) => s.side === 'left')
              .map((s) => (
                <TempoStrip key={s.id} session={session} deck={deckOf(s.id)} />
              ))}
            <div
              className="deck-col"
              style={{
                gridTemplateRows: ids
                  .map(
                    // A deck panel never shrinks past its keys and transport.
                    (id) =>
                      `minmax(${isDeck(id) ? 'min-content' : `${MIN_H[id]}px`}, ${sizes[id]}fr)`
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
                      className="panel-grip"
                      aria-label={`Move ${DECK_PANELS[id]}: drag it onto another panel to swap them`}
                      title={`Drag onto another panel to swap ${DECK_PANELS[id]} with it`}
                      onPointerDown={(ev) => {
                        if (ev.button !== 0) return
                        ev.currentTarget.setPointerCapture(ev.pointerId)
                        setLifted(id)
                        setPointer({ x: ev.clientX, y: ev.clientY })
                      }}
                      onPointerMove={(ev) => {
                        if (!ev.currentTarget.hasPointerCapture(ev.pointerId)) return
                        setPointer({ x: ev.clientX, y: ev.clientY })
                        const over = slotAt(ev.clientX, ev.clientY)
                        setTarget(over === id ? null : over)
                      }}
                      onPointerUp={(ev) => {
                        const over = slotAt(ev.clientX, ev.clientY)
                        if (over !== null) layout.swap(id, over)
                        endMove()
                      }}
                      onPointerCancel={endMove}
                    >
                      <span className="grip-dots" />
                      <span className="grip-word">Move</span>
                    </button>
                    <PanelView session={session} id={id} />
                    {target === id && lifted !== null ? (
                      <div className="swap-hint">
                        <span>{`Swap ${DECK_PANELS[lifted]} with ${DECK_PANELS[id]}`}</span>
                      </div>
                    ) : null}
                  </div>
                </Fragment>
              ))}
            </div>
            {strips[col]
              .filter((s) => s.side === 'right')
              .map((s) => (
                <TempoStrip key={s.id} session={session} deck={deckOf(s.id)} />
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
      {lifted !== null && pointer !== null ? (
        <div className="drag-ghost" style={{ left: pointer.x, top: pointer.y }} aria-hidden="true">
          <strong>{DECK_PANELS[lifted]}</strong>
          <span>
            {target === null
              ? 'Drop it on another panel to swap'
              : `Swap with ${DECK_PANELS[target]}`}
          </span>
        </div>
      ) : null}
    </div>
  )
}
