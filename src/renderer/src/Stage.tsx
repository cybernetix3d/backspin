// Everything under the top bar: the waveforms, the decks as the open view draws them, and the
// library. One bar sits above the library in every view, and drags to size it.
import { useRef, useSyncExternalStore } from 'react'
import type { DeckId } from '../../shared/types'
import { CompactDeck } from './CompactDeck'
import { DeckGrid } from './DeckGrid'
import { DeckStrip } from './DeckStrip'
import { VIEWS, type DeckSize } from './layout'
import { LibraryPanel } from './LibraryPanel'
import { MiniMixer } from './MiniMixer'
import { stageRows } from './panelSizes'
import type { Session } from './session'
import { PerformanceWave, ZoomWave } from './Waveform'

const DECKS: DeckId[] = [0, 1]

function Decks({ session, size }: { session: Session; size: DeckSize }): React.JSX.Element {
  const view = useSyncExternalStore(session.subscribe, session.getView)
  if (size === 'full') return <DeckGrid session={session} />
  if (size === 'line')
    return (
      <div className="strips">
        {DECKS.map((d) => (
          <DeckStrip key={d} session={session} deck={d} view={view.decks[d]} size="line" />
        ))}
      </div>
    )
  return (
    <div className="strips with-mixer">
      <CompactDeck session={session} deck={0} view={view.decks[0]} />
      <MiniMixer session={session} />
      <CompactDeck session={session} deck={1} view={view.decks[1]} />
    </div>
  )
}

export function Stage({ session }: { session: Session }): React.JSX.Element {
  const { layout } = session
  const { decks } = useSyncExternalStore(session.subscribe, session.getView)
  const { mode, tops, folded, arrangement } = useSyncExternalStore(layout.subscribe, layout.getView)
  const box = useRef<HTMLElement>(null)
  const size = VIEWS.find((v) => v.id === mode)?.decks ?? 'compact'
  const open = !folded.includes(mode)
  const top = tops[mode]
  const rows = stageRows(size, top, open, arrangement)
  const Lane = size === 'compact' ? PerformanceWave : ZoomWave

  return (
    <main className={`stage decks-${size}`} ref={box} style={{ gridTemplateRows: rows.stage }}>
      <div className="stage-top" style={{ gridTemplateRows: rows.top }}>
        <div className="waves">
          {DECKS.map((d) => (
            <Lane key={d} session={session} deck={d} track={decks[d].track} />
          ))}
        </div>
        <Decks session={session} size={size} />
      </div>
      {open ? (
        <div
          className="divider-bar"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize the library"
          title="Drag to resize the library. Each view keeps its own size"
          aria-valuenow={Math.round(top * 100)}
          tabIndex={0}
          onPointerDown={(ev) => ev.currentTarget.setPointerCapture(ev.pointerId)}
          onPointerMove={(ev) => {
            if (!ev.currentTarget.hasPointerCapture(ev.pointerId) || box.current === null) return
            const r = box.current.getBoundingClientRect()
            // Without the bar itself and the gap under the library, so it stays under the pointer.
            layout.setTop((ev.clientY - r.top - 4) / (r.height - 16))
          }}
          onKeyDown={(ev) => {
            const step = ev.key === 'ArrowUp' ? -0.03 : ev.key === 'ArrowDown' ? 0.03 : 0
            if (step === 0) return
            ev.stopPropagation()
            layout.setTop(top + step)
          }}
        />
      ) : null}
      <LibraryPanel session={session} />
    </main>
  )
}
