// The Help key in the top bar and the guide it opens over the app. F1, or Ctrl or Cmd with /,
// opens it too. Sound and the controller carry on while it is open.
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { HELP, searchHelp, type HelpBlock, type HelpTopic } from './helpText'

const isHelpKey = (ev: { key: string; ctrlKey: boolean; metaKey: boolean }): boolean =>
  ev.key === 'F1' || ((ev.ctrlKey || ev.metaKey) && ev.key === '/')

export function HelpButton(): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const onKey = (ev: KeyboardEvent): void => {
      if (!isHelpKey(ev)) return
      ev.preventDefault()
      setOpen(true)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <button
        type="button"
        className="hw"
        ref={button}
        aria-haspopup="dialog"
        title="How to use Backspin (F1)"
        onClick={() => setOpen(true)}
      >
        Help
      </button>
      {open ? (
        <HelpGuide
          onClose={() => {
            setOpen(false)
            button.current?.focus()
          }}
        />
      ) : null}
    </>
  )
}

function HelpGuide({ onClose }: { onClose: () => void }): React.JSX.Element {
  const titleId = useId()
  const [topicId, setTopicId] = useState(HELP[0].id)
  const [query, setQuery] = useState('')
  const page = useRef<HTMLDivElement>(null)

  const searching = query.trim() !== ''
  const found = searchHelp(query)
  const shown = searching ? found : HELP.filter((t) => t.id === topicId)

  // A different topic or search starts from the top.
  useEffect(() => {
    if (page.current !== null) page.current.scrollTop = 0
  }, [topicId, query])

  const onKeyDown = (ev: React.KeyboardEvent<HTMLDivElement>): void => {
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
    <div className="help-back" onPointerDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      {/* It can be focused, so a click on its text does not hand the keyboard back to the decks. */}
      <div
        className="help"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <header>
          <h2 id={titleId}>Help</h2>
          <input
            type="search"
            autoFocus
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
        </nav>
        <div className="help-page" ref={page} tabIndex={0} role="region" aria-label="Guide">
          {shown.length === 0 ? (
            <p role="status">Nothing found for “{query.trim()}”. Try a shorter word.</p>
          ) : (
            shown.map((t) => <Topic key={t.id} topic={t} />)
          )}
        </div>
      </div>
    </div>,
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
