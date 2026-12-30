import { useEffect, useRef } from 'react'

/**
 * A drawn button that can be clicked. `onUp` is for buttons that do something while held.
 * `onDown` is told whether Shift was held on the keyboard, which counts as the deck's Shift.
 */
export function Press(props: {
  label: string
  /** Shown on hover instead of the label, when there is more to say. */
  hint?: string
  className: string
  x: number
  y: number
  on?: boolean
  style?: React.CSSProperties
  part?: string
  onDown: (shift: boolean) => void
  onUp?: () => void
  onClear?: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const { label, hint, className, x, y, on, style, part, onDown, onUp, onClear, children } = props
  // If the button leaves the screen while held, it counts as let go.
  const release = useRef<(() => void) | null>(null)
  useEffect(() => () => release.current?.(), [])
  const letGo = (): void => {
    release.current = null
    onUp?.()
  }
  return (
    <g
      role="button"
      aria-label={label}
      aria-pressed={on}
      className={`press ${className}${on ? ' on' : ''}`}
      data-part={part}
      transform={`translate(${x} ${y})`}
      style={style}
      onPointerDown={(ev) => {
        if (ev.button !== 0) return
        ev.currentTarget.setPointerCapture(ev.pointerId)
        release.current = onUp ?? null
        onDown(ev.shiftKey)
      }}
      onPointerUp={(ev) => {
        if (ev.button === 0) letGo()
      }}
      onPointerCancel={letGo}
      onContextMenu={(ev) => {
        ev.preventDefault()
        onClear?.()
      }}
    >
      <title>{hint ?? label}</title>
      {children}
    </g>
  )
}
