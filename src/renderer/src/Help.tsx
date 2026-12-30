// The Help key in the top bar and the guide it opens over the app. F1, or Ctrl or Cmd with /,
// opens it too. Sound and the controller carry on while it is open.
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { isHelpKey, onOpenHelp, openHelp, type HelpPlace } from './helpOpen'
import { HELP, searchHelp, type HelpBlock, type HelpTopic } from './helpText'
import { tipStore } from './tips'

export function HelpButton(): React.JSX.Element {
  const [place, setPlace] = useState<HelpPlace | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const from = useRef<Element | null>(null)

  useEffect(() => {
    const onKey = (ev: KeyboardEvent): void => {
      if (!isHelpKey(ev)) return
      ev.preventDefault()
      openHelp()
    }
    addEventListener('keydown', onKey)
    const off = onOpenHelp((to) => {
      from.current = document.activeElement
      setPlace(to ?? { topic: HELP[0].id })
    })
    return () => {
      removeEventListener('keydown', onKey)
      off()
    }
  }, [])

  return (
    <>
      <button
        type="button"
        className="hw"
        ref={button}
        aria-haspopup="dialog"
        title="How to use Backspin (F1)"
        onClick={() => openHelp()}
      >
        Help
      </button>
      {place !== null ? (
        <HelpGuide
          start={place}
          onClose={() => {
            setPlace(null)
            // Back to where it was opened from, if that is still on screen.
            const back = from.current
            if (back instanceof HTMLElement && back !== document.body && back.isConnected)
              back.focus()
            else button.current?.focus()
          }}
        />
      ) : null}
    </>
  )
}

/** A ? beside a tool that opens the guide at the part about it. */
export function HelpLink({ about, to }: { about: string; to: HelpPlace }): React.JSX.Element {
  return (
    <button
      type="button"
      className="help-link"
      aria-label={'Help with ' + about}
      title={'Help with ' + about}
      onClick={() => openHelp(to)}
    >
      ?
    </button>
  )
}

function HelpGuide({
  start,
  onClose
}: {
  start: HelpPlace
  onClose: () => void
}): React.JSX.Element {
  const titleId = useId()
  useSyncExternalStore(tipStore.subscribe, tipStore.getVersion)
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [topicId, setTopicId] = useState(start.topic)
  const [query, setQuery] = useState('')
  const page = useRef<HTMLDivElement>(null)

  const searching = query.trim() !== ''
  const found = searchHelp(query)
  const shown = searching ? found : HELP.filter((t) => t.id === topicId)

  // A modal dialog, so it also opens above the pad editor, which is one.
  useLayoutEffect(() => {
    const el = dialog.current
    el?.showModal()
    input.current?.focus()
    return () => el?.close()
  }, [])

  // A different topic or search starts from the top, or from the section asked for.
  useEffect(() => {
    if (page.current === null) return
    page.current.scrollTop = 0
    if (query !== '' || topicId !== start.topic || start.section === undefined) return
    const title = [...page.current.querySelectorAll('h4')].find(
      (h) => h.textContent === start.section
    )
    title?.scrollIntoView({ block: 'start' })
  }, [topicId, query, start])

  const onKeyDown = (ev: React.KeyboardEvent<HTMLDialogElement>): void => {
    // Nothing typed here reaches the decks or the track list.
    ev.stopPropagation()
    if (ev.key === 'Escape' || isHelpKey(ev)) {
      ev.preventDefault()
      onClose()
    } else if (ev.key === 'Tab') {
      // Focus stays inside until it is closed.
      const all = [
        ...ev.currentTarget.querySelectorAll<HTMLElement>('button, input, [tabindex="0"]')
      ]
      const at = all.indexOf(document.activeElement as HTMLElement)
      const to = ev.shiftKey ? (at <= 0 ? all.length - 1 : at - 1) : (at + 1) % all.length
      ev.preventDefault()
      all[to]?.focus()
    }
  }

  return createPortal(
    <dialog
      ref={dialog}
      role="dialog"
      className="help-back"
      aria-labelledby={titleId}
      onCancel={(ev) => {
        ev.preventDefault()
        onClose()
      }}
      onKeyDown={onKeyDown}
      onPointerDown={(ev) => ev.target === ev.currentTarget && onClose()}
    >
      {/* It can be focused, so a click on its text does not hand the keyboard back to the decks. */}
      <div className="help" tabIndex={-1}>
        <header>
          <h2 id={titleId}>Help</h2>
          <input
            type="search"
            ref={input}
            aria-label="Search help"
            placeholder="Search help"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
          />
          <button type="button" className="hw" onClick={onClose}>
            Close
          </button>
        </header>
        <nav aria-label="Help topics">
          {HELP.map((t) => (
            <button
              type="button"
              key={t.id}
              aria-current={!searching && t.id === topicId}
              onClick={() => {
                setTopicId(t.id)
                setQuery('')
              }}
            >
              {t.title}
            </button>
          ))}
          <label title="Short tips in the library, only while nothing is playing">
            <input
              type="checkbox"
              checked={tipStore.on}
              onChange={(ev) => tipStore.turn(ev.target.checked)}
            />
            Show tips in the app
          </label>
        </nav>
        <div className="help-page" ref={page} tabIndex={0} role="region" aria-label="Guide">
          {shown.length === 0 ? (
            <p role="status">Nothing found for “{query.trim()}”. Try a shorter word.</p>
          ) : (
            shown.map((t) => <Topic key={t.id} topic={t} />)
          )}
        </div>
      </div>
    </dialog>,
    document.body
  )
}

function Topic({ topic }: { topic: HelpTopic }): React.JSX.Element {
  return (
    <article>
      <h3>{topic.title}</h3>
      {topic.sections.map((s) => (
        <section key={s.title}>
          <h4>{s.title}</h4>
          {s.blocks.map((b, i) => (
            <Block key={i} block={b} />
          ))}
        </section>
      ))}
    </article>
  )
}

function Block({ block }: { block: HelpBlock }): React.JSX.Element {
  switch (block.kind) {
    case 'text':
      return <p>{block.text}</p>
    case 'steps':
      return (
        <ol>
          {block.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      )
    case 'bullets':
      return (
        <ul>
          {block.items.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      )
    case 'list':
      return (
        <dl>
          {block.items.map(([name, about]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{about}</dd>
            </div>
          ))}
        </dl>
      )
    case 'table':
      return (
        <table>
          <thead>
            <tr>
              {block.head.map((h, i) => (
                <th key={i} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map(([name, ...cells]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {cells.map((c, i) => (
                  <td key={i}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )
  }
}
