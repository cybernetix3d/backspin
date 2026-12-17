// A deck's memory cues, as on a CDJ: MEMORY marks the place (or saves the loop playing),
// CALL goes back and forward through them, and the list shows every hot cue, memory cue and
// saved loop on the track, to jump to, name or delete.
import { useEffect, useRef, useState } from 'react'
import type { DeckId, HotCue, MemoryCue } from '../../shared/types'
import type { Session } from './session'
import { formatTime, useFrame } from './useFrame'
import { hotCueVar } from './palette'

const Back = (): React.JSX.Element => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="M8 2 4 6l4 4" />
  </svg>
)
const Forward = (): React.JSX.Element => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="m4 2 4 4-4 4" />
  </svg>
)

export function CueList({
  session,
  deck,
  loaded
}: {
  session: Session
  deck: DeckId
  loaded: boolean
}): React.JSX.Element {
  const { perf } = session
  const [memory, setMemory] = useState<readonly MemoryCue[]>([])
  const [hot, setHot] = useState<readonly (HotCue | null)[]>([])
  const [open, setOpen] = useState(false)
  const [naming, setNaming] = useState<{ index: number; text: string } | null>(null)
  const box = useRef<HTMLDivElement>(null)

  // The lists change rarely; take a new copy only when they do.
  useFrame(() => {
    const d = perf.decks[deck]
    if (d.memoryCues !== memory) setMemory(d.memoryCues)
    if (d.hotCues !== hot) setHot(d.hotCues)
  })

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

  const set = hot.flatMap((c, i) => (c === null ? [] : [{ cue: c, i }]))

  return (
    <div className="cue-list" ref={box}>
      <span className="housing-label">Memory</span>
      <span className="housing">
        <button
          type="button"
          className="hw"
          title="Call: go to the memory cue before this one"
          aria-label="Previous memory cue"
          disabled={memory.length === 0}
          onClick={() => perf.callMemoryCue(deck, -1)}
        >
          <Back />
        </button>
        <button
          type="button"
          className="hw c-memory"
          title="Memory: mark this place, or save the loop that is playing"
          disabled={!loaded}
          onClick={() => perf.addMemoryCue(deck)}
        >
          Mem
        </button>
        <button
          type="button"
          className="hw"
          title="Call: go to the next memory cue"
          aria-label="Next memory cue"
          disabled={memory.length === 0}
          onClick={() => perf.callMemoryCue(deck, 1)}
        >
          <Forward />
        </button>
        <button
          type="button"
          className={`hw${open ? ' on' : ''}`}
          aria-expanded={open}
          aria-haspopup="dialog"
          title="Every cue and loop on this track"
          disabled={!loaded}
          onClick={() => setOpen(!open)}
        >
          Cues {memory.length + set.length > 0 ? memory.length + set.length : ''}
        </button>
      </span>
      {open ? (
        <div className="cue-pop" role="dialog" aria-label="Cues and loops">
          {set.length === 0 && memory.length === 0 ? (
            <p className="empty">
              No cues yet. Press MEM to mark a place, or set hot cues on the pads.
            </p>
          ) : null}
          {set.length > 0 ? <h4>Hot cues</h4> : null}
          {set.map(({ cue, i }) => (
            <div className="row" key={`h${i}`}>
              <button
                type="button"
                className="go"
                title="Jump here"
                onClick={() => {
                  perf.pad(deck, 'hotcue', i, true)
                  perf.pad(deck, 'hotcue', i, false)
                }}
              >
                <span className="tag" style={{ background: cue.color ?? `var(${hotCueVar(i)})` }}>
                  {'ABCDEFGH'[i]}
                </span>
                <span className="time">{formatTime(cue.sec)}</span>
                <span className="name">{cue.name}</span>
              </button>
              <button
                type="button"
                className="drop"
                aria-label={`Delete hot cue ${'ABCDEFGH'[i]}`}
                title="Delete"
                onClick={() => perf.clearHotCue(deck, i)}
              >
                ×
              </button>
            </div>
          ))}
          {memory.length > 0 ? <h4>Memory cues and loops</h4> : null}
          {memory.map((cue, index) => (
            <div className="row" key={`m${index}-${cue.sec}`}>
              {naming?.index === index ? (
                <form
                  className="go"
                  onSubmit={(ev) => {
                    ev.preventDefault()
                    perf.renameMemoryCue(deck, index, naming.text)
                    setNaming(null)
                  }}
                >
                  <span className={`tag mem${cue.endSec === null ? '' : ' loop'}`} />
                  <input
                    aria-label="Name"
                    value={naming.text}
                    autoFocus
                    onChange={(ev) => setNaming({ index, text: ev.currentTarget.value })}
                    onBlur={() => setNaming(null)}
                    onKeyDown={(ev) => {
                      ev.stopPropagation()
                      if (ev.key === 'Escape') setNaming(null)
                    }}
                  />
                </form>
              ) : (
                <button
                  type="button"
                  className="go"
                  title={cue.endSec === null ? 'Go here' : 'Go here and loop'}
                  onClick={() => perf.goToMemoryCue(deck, index)}
                  onDoubleClick={() => setNaming({ index, text: cue.name })}
                >
                  <span className={`tag mem${cue.endSec === null ? '' : ' loop'}`} />
                  <span className="time">
                    {formatTime(cue.sec)}
                    {cue.endSec === null ? '' : ` to ${formatTime(cue.endSec)}`}
                  </span>
                  <span className="name">{cue.name || (cue.endSec === null ? '' : 'Loop')}</span>
                </button>
              )}
              <button
                type="button"
                className="drop"
                title="Name it"
                aria-label="Name this cue"
                onClick={() => setNaming({ index, text: cue.name })}
              >
                ✎
              </button>
              <button
                type="button"
                className="drop"
                aria-label="Delete this cue"
                title="Delete"
                onClick={() => perf.removeMemoryCue(deck, index)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
