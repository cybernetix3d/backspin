// The output readout in the top bar. Clicking it lists the sound outputs to play through.
import { useEffect, useRef, useState } from 'react'
import { saveOutput, savedOutput } from './outputChoice'
import type { Session } from './session'

export function OutputMenu({
  session,
  text,
  warn
}: {
  session: Session
  text: string
  warn: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [names, setNames] = useState<string[] | null>(null)
  const [chosen, setChosen] = useState(savedOutput)
  const box = useRef<HTMLDivElement>(null)
  const playing = session.view.output?.deviceName ?? null

  useEffect(() => {
    if (!open) return
    let alive = true
    void session.engine.listOutputs().then((n) => alive && setNames(n))
    const away = (ev: PointerEvent): void => {
      if (!box.current?.contains(ev.target as Node)) setOpen(false)
    }
    const esc = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') setOpen(false)
    }
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc)
    return () => {
      alive = false
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', esc)
    }
  }, [open, session])

  const pick = (name: string | null): void => {
    setChosen(name)
    saveOutput(name)
    session.engine.chooseOutput(name)
    setOpen(false)
  }
  const isPlaying = (name: string): boolean =>
    playing !== null && playing.toLowerCase().includes(name.toLowerCase())

  return (
    <div className="panel-menu output-menu" ref={box}>
      <button
        type="button"
        className={`chip${warn ? ' warn' : ''}`}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Choose where the sound comes out"
        onClick={() => setOpen(!open)}
      >
        {text}
        <svg viewBox="0 0 10 6" width="10" height="6" aria-hidden="true">
          <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {open ? (
        <div className="menu" role="menu" aria-label="Sound output">
          <button
            type="button"
            role="menuitemradio"
            aria-checked={chosen === null}
            onClick={() => pick(null)}
          >
            <span className="led" />
            <span>
              Automatic
              <small>The controller when it is plugged in, otherwise this computer</small>
            </span>
          </button>
          <hr />
          {names === null ? (
            <p className="menu-note">Looking for outputs</p>
          ) : names.length === 0 ? (
            <p className="menu-note">No outputs found</p>
          ) : (
            names.map((name) => (
              <button
                type="button"
                key={name}
                role="menuitemradio"
                aria-checked={chosen === name}
                onClick={() => pick(name)}
              >
                <span className="led" />
                <span>
                  {name}
                  {isPlaying(name) ? <small>Playing now</small> : null}
                </span>
              </button>
            ))
          )}
          {chosen !== null && names !== null && !names.includes(chosen) ? (
            <p className="menu-note">{`${chosen} is not plugged in, so Automatic is used until it is`}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
