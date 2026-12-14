/** A short message about something that needs the person's attention. */
export function Notice({ text }: { text: string | null }): React.JSX.Element | null {
  if (text === null) return null
  return (
    <span className="notice" role="status">
      {text}
    </span>
  )
}
