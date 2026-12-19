// Small questions the library asks: are you sure, what name, which tempo. Drawn by the app,
// over everything, until answered. Esc or a click outside is the same as Cancel.
import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { TAPS, TapTempo } from './tempo'

export type DialogSpec =
  | {
      kind: 'choose'
      title: string
      text: string
      /** The last one is the main answer. Cancel comes first, on its own. */
      choices: { label: string; value: string; danger?: boolean }[]
    }
  | {
      kind: 'text'
      title: string
      text?: string
      label: string
      value: string
      suggestions?: string[]
      ok: string
      /** What is wrong with the answer, or null if it will do. */
      check: (value: string) => string | null
    }
  | { kind: 'tap'; title: string }

interface Props {
  spec: DialogSpec
  /** The value chosen or typed, the tempo tapped, or null for Cancel. */
  onDone: (answer: string | null) => void
}

export function LibraryDialog({ spec, onDone }: Props): React.JSX.Element {
  const titleId = useId()
  const cancel = (): void => onDone(null)

  const onKeyDown = (ev: React.KeyboardEvent<HTMLDivElement>): void => {
    // Nothing typed here reaches the decks or the track list.
    ev.stopPropagation()
    if (ev.key === 'Escape') {
      ev.preventDefault()
      cancel()
    } else if (ev.key === 'Tab') {
      // Focus stays inside until it is answered.
      const all = [
        ...ev.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input')
      ]
      const at = all.indexOf(document.activeElement as HTMLElement)
      const to = ev.shiftKey ? (at <= 0 ? all.length - 1 : at - 1) : (at + 1) % all.length
      ev.preventDefault()
      all[to]?.focus()
    }
  }

  return createPortal(
    <div
      className="lib-dialog-back"
      onPointerDown={(ev) => ev.target === ev.currentTarget && cancel()}
    >
      <div
        className="lib-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId}>{spec.title}</h2>
        {spec.kind === 'choose' ? (
          <Choose spec={spec} onDone={onDone} />
        ) : spec.kind === 'text' ? (
          <Ask spec={spec} onDone={onDone} />
        ) : (
          <Tap onDone={onDone} />
        )}
      </div>
    </div>,
    document.body
  )
}

function Choose({
  spec,
  onDone
}: {
  spec: Extract<DialogSpec, { kind: 'choose' }>
  onDone: Props['onDone']
}): React.JSX.Element {
  const last = spec.choices.length - 1
  return (
    <>
      <p>{spec.text}</p>
      <div className="answers">
        <button type="button" onClick={() => onDone(null)}>
          Cancel
        </button>
        {spec.choices.map((c, i) => (
          <button
            type="button"
            key={c.value}
            className={c.danger ? 'danger' : i === last ? 'main' : undefined}
            autoFocus={i === last}
            onClick={() => onDone(c.value)}
          >
            {c.label}
          </button>
        ))}
      </div>
    </>
  )
}

function Ask({
  spec,
  onDone
}: {
  spec: Extract<DialogSpec, { kind: 'text' }>
  onDone: Props['onDone']
}): React.JSX.Element {
  const [value, setValue] = useState(spec.value)
  const [problem, setProblem] = useState<string | null>(null)
  const inputId = useId()
  const submit = (ev: React.FormEvent): void => {
    ev.preventDefault()
    const wrong = spec.check(value)
    if (wrong === null) onDone(value.trim())
    else setProblem(wrong)
  }
  return (
    <form onSubmit={submit}>
      {spec.text === undefined ? null : <p>{spec.text}</p>}
      <label htmlFor={inputId}>{spec.label}</label>
      <input
        id={inputId}
        list={spec.suggestions?.length ? inputId + '-choices' : undefined}
        autoFocus
        value={value}
        aria-invalid={problem !== null}
        onFocus={(ev) => ev.currentTarget.select()}
        onChange={(ev) => {
          setValue(ev.target.value)
          setProblem(null)
        }}
      />
      {spec.suggestions?.length ? (
        <datalist id={inputId + '-choices'}>
          {spec.suggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      ) : null}
      {problem === null ? null : (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <div className="answers">
        <button type="button" onClick={() => onDone(null)}>
          Cancel
        </button>
        <button type="submit" className="main">
          {spec.ok}
        </button>
      </div>
    </form>
  )
}

/** Tap a key or the button in time with the music: the tempo is the average of the last taps. */
function Tap({ onDone }: { onDone: Props['onDone'] }): React.JSX.Element {
  const [tempo] = useState(() => new TapTempo())
  const [shown, setShown] = useState<{ bpm: number | null; count: number }>({
    bpm: null,
    count: 0
  })
  const tap = (ms: number): void => {
    const bpm = tempo.tap(ms)
    setShown({ bpm, count: tempo.count })
  }
  const use = (): void => {
    if (shown.bpm !== null) onDone(String(shown.bpm))
  }
  return (
    <div
      onKeyDown={(ev) => {
        if (ev.key === ' ' || ev.key.toLowerCase() === 't') {
          ev.preventDefault()
          if (!ev.repeat) tap(ev.timeStamp)
        } else if (ev.key === 'Enter' && (ev.target as Element).classList.contains('tap')) {
          ev.preventDefault()
          use()
        }
      }}
    >
      <p>Tap T or Space in time with the beat, or click Tap. The last {TAPS} taps are averaged.</p>
      <output className="tapped" aria-live="polite">
        {shown.bpm === null
          ? shown.count === 0
            ? 'Start tapping'
            : 'Keep tapping'
          : shown.bpm.toFixed(2)}
        {shown.bpm === null ? null : <small> BPM</small>}
      </output>
      <div className="answers">
        <button type="button" onClick={() => onDone(null)}>
          Cancel
        </button>
        <button
          type="button"
          className="tap"
          autoFocus
          onPointerDown={(ev) => tap(ev.timeStamp)}
          onClick={(ev) => ev.preventDefault()}
        >
          Tap
        </button>
        <button type="button" className="main" disabled={shown.bpm === null} onClick={use}>
          Use this BPM
        </button>
      </div>
    </div>
  )
}
