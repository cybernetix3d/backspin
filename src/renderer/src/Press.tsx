/** A drawn button that can be clicked. `onUp` is for buttons that do something while held. */
export function Press(props: {
  label: string
  className: string
  x: number
  y: number
  on?: boolean
  style?: React.CSSProperties
  part?: string
  onDown: () => void
  onUp?: () => void
  onClear?: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const { label, className, x, y, on, style, part, onDown, onUp, onClear, children } = props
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
        onDown()
      }}
      onPointerUp={(ev) => {
        if (ev.button === 0) onUp?.()
      }}
      onPointerCancel={() => onUp?.()}
      onContextMenu={(ev) => {
        ev.preventDefault()
        onClear?.()
      }}
    >
      <title>{label}</title>
      {children}
    </g>
  )
}
