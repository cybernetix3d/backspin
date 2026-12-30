import { describe, expect, it } from 'vitest'
import { HELP, searchHelp, type HelpBlock } from '../../src/renderer/src/helpText'
import { keyFor, KEYS } from '../../src/renderer/src/keys'
import { TIPS } from '../../src/renderer/src/tips'

const titles = (query: string): string[] =>
  searchHelp(query).flatMap((t) => t.sections.map((s) => s.title))

const line = (cells: string[]): string => `| ${cells.join(' | ')} |`
function markdown(block: HelpBlock): string {
  switch (block.kind) {
    case 'text':
      return block.text.startsWith('xattr ') ? '```\n' + block.text + '\n```' : block.text
    case 'steps':
      return block.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')
    case 'bullets':
      return block.items.map((s) => `- ${s}`).join('\n')
    case 'list':
      return block.items.map(([name, about]) => `- **${name}:** ${about}`).join('\n')
    case 'table':
      return [line(block.head), line(block.head.map(() => '---')), ...block.rows.map(line)].join(
        '\n'
      )
  }
}

describe('help guide', () => {
  // Run npm run docs:guide after changing the words.
  it('is the same as docs/user-guide.md', async () => {
    const guide = [
      '# Backspin user guide',
      'This is the same text as Help in the app (F1). It is written out from `src/renderer/src/helpText.ts`, so do not edit it here.',
      ...HELP.flatMap((t) => [
        `## ${t.title}`,
        ...t.sections.flatMap((s) => [`### ${s.title}`, ...s.blocks.map(markdown)])
      ])
    ]
    await expect(guide.join('\n\n') + '\n').toMatchFileSnapshot('../../docs/user-guide.md')
  })

  it('has the part every tip points to', () => {
    for (const { id, help } of TIPS) {
      const topic = HELP.find((t) => t.id === help.topic)
      expect(
        topic?.sections.map((s) => s.title),
        id
      ).toContain(help.section)
    }
  })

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
