// Opens the help guide from anywhere: the Help key, F1, a ? beside a tool, or a tip.

export interface HelpPlace {
  topic: string
  /** The section to show, by its title. The start of the topic without one. */
  section?: string
}

const listeners = new Set<(place?: HelpPlace) => void>()

/** Without a place, the guide opens at the start. */
export function openHelp(place?: HelpPlace): void {
  for (const open of listeners) open(place)
}

export function onOpenHelp(open: (place?: HelpPlace) => void): () => void {
  listeners.add(open)
  return () => listeners.delete(open)
}

export const isHelpKey = (ev: { key: string; ctrlKey: boolean; metaKey: boolean }): boolean =>
  ev.key === 'F1' || ((ev.ctrlKey || ev.metaKey) && ev.key === '/')
