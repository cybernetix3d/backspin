// A right-click menu drawn by the app. Arrow keys move through it, Right opens a submenu and
// Left closes it, Enter chooses, Esc or a click anywhere else closes it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { placeMenu, placeSubmenu, type Box, type MenuEntry, type Point } from './menuPlace'

interface Props {
  at: Point
  entries: MenuEntry[]
  /** Read out by screen readers, such as the track's title. */
  label: string
  onClose: () => void
}

export function ContextMenu({ at, entries, label, onClose }: Props): React.JSX.Element {
  // Close on a click elsewhere, on leaving the window, and when the window changes size.
  useEffect(() => {
    const before = document.activeElement
    const away = (ev: PointerEvent): void => {
      if (!(ev.target instanceof Element) || ev.target.closest('.context-menu') === null) onClose()
    }
    addEventListener('pointerdown', away, true)
    addEventListener('blur', onClose)
    addEventListener('resize', onClose)
    return () => {
      removeEventListener('pointerdown', away, true)
      removeEventListener('blur', onClose)
      removeEventListener('resize', onClose)
      // Focus goes back where it was, unless something else, such as a dialog, has taken it.
      const now = document.activeElement
      const lost = now === null || now === document.body || now.closest('.context-menu') !== null
      if (lost && before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [onClose])

  return createPortal(
    <MenuList
      entries={entries}
      label={label}
      left={at.x}
      right={at.x}
      top={at.y}
      side={false}
      focusFirst
      onClose={onClose}
    />,
    document.body
  )
}

interface ListProps extends Box {
  entries: MenuEntry[]
  label: string
  /** Opens beside an item (left to right), rather than at a point (left, top). */
  side: boolean
  focusFirst: boolean
  onClose: () => void
  /** For a submenu: closes just this one. */
  onBack?: () => void
}

function MenuList(props: ListProps): React.JSX.Element {
  const { entries, label, left, right, top, side, focusFirst, onClose, onBack } = props
  const list = useRef<HTMLDivElement>(null)
  const [sub, setSub] = useState<{ index: number; box: Box; focus: boolean } | null>(null)

  // Placed once its size is known, so it never hangs off the window.
  useLayoutEffect(() => {
    const el = list.current
    if (el === null) return
    const size = { width: el.offsetWidth, height: el.offsetHeight }
    const view = { width: innerWidth, height: innerHeight }
    const { x, y } = side
      ? placeSubmenu({ left, right, top }, size, view)
      : placeMenu({ x: left, y: top }, size, view)
    el.style.left = `${x}px`
    el.style.top = `${y}px`
    el.style.visibility = 'visible'
  }, [left, right, top, side])

  useLayoutEffect(() => {
    if (focusFirst && list.current !== null) enabled(list.current)[0]?.focus()
  }, [focusFirst])

  const openSub = (index: number, button: HTMLElement, focus: boolean): void => {
    const r = button.getBoundingClientRect()
    setSub({ index, box: { left: r.left, right: r.right, top: r.top }, focus })
  }

  const onKeyDown = (ev: React.KeyboardEvent<HTMLDivElement>): void => {
    // Nothing typed in a menu reaches the decks or the track list.
    ev.stopPropagation()
    const el = list.current
    if (el === null) return
    const all = enabled(el)
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    const go = (i: number): void => all[(i + all.length) % all.length]?.focus()
    if (ev.key === 'ArrowDown') go(at + 1)
    else if (ev.key === 'ArrowUp') go(at < 0 ? -1 : at - 1)
    else if (ev.key === 'Home') go(0)
    else if (ev.key === 'End') go(-1)
    else if (ev.key === 'ArrowRight' && at >= 0) {
      const index = Number(all[at].dataset.index)
      const entry = entries[index]
      if (entry !== 'separator' && entry.submenu !== undefined) openSub(index, all[at], true)
    } else if ((ev.key === 'ArrowLeft' || ev.key === 'Escape') && onBack !== undefined) onBack()
    else if (ev.key === 'Escape' || ev.key === 'Tab') onClose()
    else return
    ev.preventDefault()
  }

  const open = sub === null ? undefined : entries[sub.index]
  const subEntries = open !== undefined && open !== 'separator' ? open.submenu : undefined

  return (
    <div
      ref={list}
      className="context-menu"
      role="menu"
      aria-label={label}
      style={{ visibility: 'hidden' }}
      onKeyDown={onKeyDown}
      onContextMenu={(ev) => ev.preventDefault()}
    >
      {entries.map((e, i) =>
        e === 'separator' ? (
          <hr key={`s${i}`} />
        ) : (
          <button
            type="button"
            key={e.label}
            role={e.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={e.checked}
            data-index={i}
            disabled={e.disabled}
            className={e.danger ? 'danger' : undefined}
            aria-haspopup={e.submenu === undefined ? undefined : 'menu'}
            aria-expanded={e.submenu === undefined ? undefined : sub?.index === i}
            onPointerEnter={(ev) => {
              if (e.submenu !== undefined) openSub(i, ev.currentTarget, false)
              else if (sub !== null) setSub(null)
            }}
            onClick={(ev) => {
              if (e.submenu !== undefined) return openSub(i, ev.currentTarget, true)
              if (e.checked === undefined) onClose()
              e.onSelect?.()
            }}
          >
            {e.checked === undefined ? null : (
              <b className="menu-check" aria-hidden="true">
                {e.checked ? '✓' : ''}
              </b>
            )}
            {e.swatch === undefined ? null : (
              <b className="swatch" aria-hidden="true" style={{ background: e.swatch }} />
            )}
            <span>{e.label}</span>
            {e.current === true ? <i aria-label="(set now)">✓</i> : null}
            {e.submenu === undefined ? null : <i aria-hidden="true">▸</i>}
          </button>
        )
      )}
      {sub === null || subEntries === undefined ? null : (
        <MenuList
          key={sub.index}
          entries={subEntries}
          label={open !== undefined && open !== 'separator' ? open.label : ''}
          {...sub.box}
          side
          focusFirst={sub.focus}
          onClose={onClose}
          onBack={() => {
            const index = sub.index
            setSub(null)
            const el = list.current
            if (el !== null)
              enabled(el)
                .find((b) => Number(b.dataset.index) === index)
                ?.focus()
          }}
        />
      )}
    </div>
  )
}

/** The items that can be chosen, in order. Not those of a submenu. */
function enabled(el: HTMLElement): HTMLButtonElement[] {
  return [...el.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)')]
}
