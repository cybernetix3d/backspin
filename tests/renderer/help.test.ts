import { describe, expect, it } from 'vitest'
import { HELP, searchHelp } from '../../src/renderer/src/helpText'
import { keyFor, KEYS } from '../../src/renderer/src/keys'

const titles = (query: string): string[] =>
  searchHelp(query).flatMap((t) => t.sections.map((s) => s.title))

describe('help guide', () => {
  it('shows everything with nothing searched for', () => {
    expect(searchHelp('  ')).toEqual(HELP)
  })

  it('finds how to shift the beat grid, whatever order the words come in', () => {
    expect(titles('beat grid shift')).toContain('Shift the beat grid')
    expect(titles('GRID')).toContain('Shift the beat grid')
  })

  it('keeps only the sections that match', () => {
    expect(titles('rekordbox xml')).toEqual(['Import from rekordbox'])
    expect(searchHelp('zzzz')).toEqual([])
  })

  it('lists every deck shortcut the app listens for', () => {
    const table = HELP.find((t) => t.id === 'keyboard')?.sections[0].blocks[0]
    const keys = table?.kind === 'table' ? table.rows.flatMap((r) => r.slice(1)) : []
    expect(keys).not.toContain('')
    expect(new Set(keys).size).toBe(Object.keys(KEYS).length)
    expect(keyFor(0, 'play')).toBe('X')
    expect(keyFor(1, 'play')).toBe('/')
    expect(keyFor(1, 7)).toBe('P')
  })

  it('has one topic for each id', () => {
    expect(new Set(HELP.map((t) => t.id)).size).toBe(HELP.length)
  })
})
