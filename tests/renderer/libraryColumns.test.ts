import { describe, expect, test } from 'vitest'
import { columnLayout, readColumns } from '../../src/renderer/src/libraryColumns'

describe('library columns', () => {
  test('manual choices survive resizing and keep the playlist number separate', () => {
    const saved = readColumns('{"album":true,"genre":false,"preview":false,"groups":true}')
    for (const width of [650, 900, 1200, 1500]) {
      const list = columnLayout(width, false, saved)
      const playlist = columnLayout(width, true, saved)
      const keys = list.columns.map((c) => c.key)
      expect(keys).toEqual(expect.arrayContaining(['title', 'album', 'groups']))
      expect(keys).not.toContain('genre')
      expect(keys).not.toContain('preview')
      expect(playlist.columns).toEqual(list.columns)
      expect(playlist.minWidth - list.minWidth).toBe(width <= 990 ? 32 : 40)
      expect(playlist.template.endsWith(list.template)).toBe(true)
    }
  })
  test('restoring defaults brings back responsive columns', () => {
    const keys = (width: number): string[] =>
      columnLayout(width, false, {}).columns.map((c) => c.key)
    expect(keys(680)).not.toContain('genre')
    expect(keys(900)).toContain('genre')
    expect(keys(900)).not.toContain('addedAt')
    expect(keys(1050)).toContain('addedAt')
    expect(keys(1050)).not.toContain('album')
    expect(keys(1400)).toContain('album')
    expect(keys(1400)).not.toContain('path')
  })
  test('unknown and broken preferences cannot hide the title or its load controls', () => {
    expect(readColumns('{"title":false,"unknown":true,"album":1,"artist":false}')).toEqual({
      artist: false
    })
    expect(readColumns('not json')).toEqual({})
    expect(readColumns(null)).toEqual({})
  })
})
