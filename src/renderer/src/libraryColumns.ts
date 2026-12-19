import type { SortKey } from '../../shared/library'

export type ColumnKey = SortKey | 'art' | 'preview'
export type ColumnChoices = Partial<Record<ColumnKey, boolean>>
export const COLUMN_STORAGE = 'library-columns'

interface Column {
  key: ColumnKey
  label: string
  /** A chosen column stays visible even below its usual breakpoint. */
  above?: number
  numeric?: boolean
  width: number
  compact?: number
  flex?: number
}

export const COLUMNS: Column[] = [
  { key: 'art', label: 'Artwork', width: 38, compact: 30 },
  { key: 'preview', label: 'Preview', width: 78, compact: 62, flex: 1.35 },
  { key: 'title', label: 'Title', width: 174, compact: 132, flex: 2.6 },
  { key: 'artist', label: 'Artist', width: 96, compact: 72, flex: 1.6 },
  { key: 'bpm', label: 'BPM', numeric: true, width: 96, compact: 75 },
  { key: 'key', label: 'Key', width: 110, compact: 92 },
  { key: 'rating', label: 'Rating', width: 92, compact: 83, above: 770 },
  { key: 'durationSec', label: 'Length', numeric: true, width: 70, compact: 60 },
  { key: 'genre', label: 'Genre', width: 88, compact: 76, flex: 1.1, above: 770 },
  { key: 'groups', label: 'Groups', width: 100, flex: 1.1, above: Infinity },
  { key: 'album', label: 'Album', width: 110, flex: 1.4, above: 1250 },
  { key: 'year', label: 'Year', numeric: true, width: 62, above: 1250 },
  { key: 'format', label: 'Type', width: 96, above: 1250 },
  { key: 'addedAt', label: 'Added', numeric: true, width: 102, above: 990 },
  { key: 'playedAt', label: 'Last played', numeric: true, width: 102, above: Infinity },
  { key: 'path', label: 'File path', width: 190, flex: 2, above: Infinity }
]

export function readColumns(raw: string | null): ColumnChoices {
  const choices: ColumnChoices = {}
  try {
    const saved = JSON.parse(raw ?? '{}')
    for (const { key } of COLUMNS) {
      if (key !== 'title' && typeof saved?.[key] === 'boolean') choices[key] = saved[key]
    }
  } catch {
    // Unreadable preference. Keep the responsive defaults.
  }
  return choices
}

/** The header and virtual rows share one template, including the playlist number when present. */
export function columnLayout(
  width: number,
  numbered: boolean,
  choices: ColumnChoices
): { columns: Column[]; template: string; minWidth: number } {
  const compact = width <= 990
  const columns = COLUMNS.filter(
    ({ key, above = 0 }) => key === 'title' || (choices[key] ?? width > above)
  )
  let minWidth = numbered ? (compact ? 32 : 40) : 0
  const sizes = numbered ? [minWidth + 'px'] : []
  for (const col of columns) {
    const px = compact ? (col.compact ?? col.width) : col.width
    minWidth += px
    sizes.push(col.flex ? `minmax(${px}px, ${col.flex}fr)` : px + 'px')
  }
  return { columns, template: sizes.join(' '), minWidth }
}
