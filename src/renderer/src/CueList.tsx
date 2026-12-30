// Cue prep is available beside the title in slim views and beside MEMORY in Full decks.
import { useId, useMemo, useState } from 'react'
import { mixCues } from '../../audio/mixCues'
import type { DeckId, HotCue, MemoryCue } from '../../shared/types'
import { HelpLink } from './Help'
import type { DeckTrack, Session } from './session'
import { formatTime, useFrame } from './useFrame'
import { hotCueVar } from './palette'
import './styles/cuePrep.css'

interface Props {
  session: Session
  deck: DeckId
  track: DeckTrack | null
  compact: boolean
}

export function CueList({ session, deck, track, compact }: Props): React.JSX.Element {
  const { perf } = session
  const [memory, setMemory] = useState(perf.decks[deck].memoryCues)
  const [hot, setHot] = useState(perf.decks[deck].hotCues)
  const [open, setOpen] = useState(false)
  const id = useId()
  const letter = 'AB'[deck]

  useFrame(() => {
    const d = perf.decks[deck]
    if (d.memoryCues !== memory) setMemory(d.memoryCues)
    if (d.hotCues !== hot) setHot(d.hotCues)
  })

  const proposed = useMemo(
    () =>
      !open || track === null
        ? []
        : mixCues(track.zoom, track.sampleRate, track.durationSec, track.grid),
    [open, track]
  )
  const available = proposed.filter((_, i) => hot[i] === null).length
  const count = memory.length + hot.filter(Boolean).length

  const call = (direction: -1 | 1): React.JSX.Element => {
    const label = direction < 0 ? 'Previous memory cue' : 'Next memory cue'
    return (
      <button
        type="button"
        className="hw"
        aria-label={label}
        title={label}
        disabled={memory.length === 0}
        onClick={() => perf.callMemoryCue(deck, direction)}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path d={direction < 0 ? 'M8 2 4 6l4 4' : 'm4 2 4 4-4 4'} />
        </svg>
      </button>
    )
  }
  const addMemory = (text: string): React.JSX.Element => (
    <button
      type="button"
      className="hw small c-memory"
      title="Mark this place, or save the loop that is playing"
      disabled={track === null}
      onClick={() => perf.addMemoryCue(deck)}
    >
      {text}
    </button>
  )

  return (
    <div className="cue-list">
      {!compact && <span className="housing-label">Memory</span>}
      <span className="housing">
        {!compact && (
          <>
            {call(-1)}
            {addMemory('Mem')}
            {call(1)}
          </>
        )}
        <button
          type="button"
          className={`hw cue-key${open ? ' on' : ''}`}
          popoverTarget={id}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`Deck ${letter} cues and loops, ${count} saved`}
          title="Set hot cues, prepare mix points and save loops"
          disabled={track === null}
        >
          {compact && (
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 14V2h10L10 6l3 4H3" />
            </svg>
          )}
          <span>Cues</span>
          {count > 0 ? count : null}
        </button>
      </span>
      <div
        className="cue-pop cue-prep"
        id={id}
        popover="auto"
        role="dialog"
        aria-label={`Deck ${letter} cues and loops`}
        onToggle={(ev) => setOpen(ev.newState === 'open')}
      >
        {open && (
          <>
            <div className="cue-heading">
              <h4>Hot cues · Deck {letter}</h4>
              {available > 0 && (
                <button
                  type="button"
                  className="hw small c-grid"
                  title="Add the suggested mix points to empty pads A–D"
                  onClick={() => perf.addMixCues(deck, proposed)}
                >
                  Add {available} mix {available === 1 ? 'cue' : 'cues'}
                </button>
              )}
              <HelpLink about="cues" to={{ topic: 'pads', section: 'Cue and memory cues' }} />
              <button
                type="button"
                className="drop"
                popoverTarget={id}
                popoverTargetAction="hide"
                aria-label="Close cues"
              >
                ×
              </button>
            </div>
            {hot.map((cue, i) => {
              const label = 'ABCDEFGH'[i]
              const color = cue?.color ?? `var(${hotCueVar(i)})`
              const suggestion = proposed[i]
              const tag = (
                <span className="tag" style={cue ? { background: color } : { color }}>
                  {label}
                </span>
              )
              return cue === null ? (
                <div className="row vacant" key={i}>
                  <button
                    type="button"
                    className="go"
                    aria-label={`Set hot cue ${label} here`}
                    onClick={() => perf.addHotCue(deck, i)}
                  >
                    {tag} + Set here
                  </button>
                  {suggestion && (
                    <button
                      type="button"
                      className="suggestion"
                      title={`Add ${suggestion.name} to pad ${label}`}
                      onClick={() => perf.addHotCue(deck, i, suggestion)}
                    >
                      + {suggestion.name} <span className="time">{formatTime(suggestion.sec)}</span>
                    </button>
                  )}
                </div>
              ) : (
                <CueRow
                  key={`h${i}-${cue.sec}`}
                  tag={tag}
                  cue={cue}
                  label={`hot cue ${label}`}
                  jump={() => perf.goToHotCue(deck, i)}
                  rename={(name) => perf.renameHotCue(deck, i, name)}
                  clear={() => perf.clearHotCue(deck, i)}
                />
              )
            })}
            <div className="cue-heading">
              <h4>Memory cues and loops</h4>
              {addMemory('+ Memory')}
            </div>
            {memory.map((cue, i) => (
              <CueRow
                key={`m${cue.sec}-${cue.endSec}`}
                cue={cue}
                label={`memory cue ${i + 1}`}
                tag={<span className={`tag mem${cue.endSec === null ? '' : ' loop'}`} />}
                jump={() => perf.goToMemoryCue(deck, i)}
                rename={(name) => perf.renameMemoryCue(deck, i, name)}
                clear={() => perf.removeMemoryCue(deck, i)}
              />
            ))}
          </>
        )}
      </div>
    </div>
  )
}

function CueRow({
  tag,
  cue,
  label,
  jump,
  rename,
  clear
}: {
  tag: React.JSX.Element
  cue: HotCue | MemoryCue
  label: string
  jump: () => void
  rename: (name: string) => void
  clear: () => void
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const end = 'endSec' in cue ? cue.endSec : null
  return (
    <div className="row">
      {editing ? (
        <div className="go">
          {tag}
          <input
            aria-label={`Name ${label}`}
            autoFocus
            defaultValue={cue.name}
            onFocus={(ev) => ev.currentTarget.select()}
            onBlur={(ev) => {
              if (ev.currentTarget.value !== cue.name) rename(ev.currentTarget.value)
              setEditing(false)
            }}
            onKeyDown={(ev) => {
              ev.stopPropagation()
              if (ev.key === 'Escape') {
                ev.preventDefault()
                ev.currentTarget.value = cue.name
                ev.currentTarget.blur()
              } else if (ev.key === 'Enter') ev.currentTarget.blur()
            }}
          />
        </div>
      ) : (
        <button
          type="button"
          className="go"
          title={end === null ? 'Jump here' : 'Jump here and loop'}
          onClick={jump}
        >
          {tag}
          <span className="time">
            {formatTime(cue.sec)}
            {end === null ? '' : ` to ${formatTime(end)}`}
          </span>
          <span className="name">{cue.name || (end === null ? '' : 'Loop')}</span>
        </button>
      )}
      <button
        type="button"
        className="drop"
        title="Rename"
        aria-label={`Name ${label}`}
        onClick={() => setEditing(true)}
      >
        ✎
      </button>
      <button
        type="button"
        className="drop"
        title="Delete"
        aria-label={`Delete ${label}`}
        onClick={clear}
      >
        ×
      </button>
    </div>
  )
}
