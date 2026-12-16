// How library details are written out in the list.

const DAY_MS = 86_400_000

export function lengthText(seconds: number | null): string {
  if (seconds === null) return ''
  const s = Math.round(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function addedText(at: number, now = Date.now()): string {
  const day = (ms: number): number => new Date(ms).setHours(0, 0, 0, 0)
  const days = Math.round((day(now) - day(at)) / DAY_MS)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  const d = new Date(at)
  const month = d.toLocaleString('en-GB', { month: 'long' }).slice(0, 3)
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`
  return `${d.getDate()} ${month}${year}`
}
