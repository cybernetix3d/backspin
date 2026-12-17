import { expect, test } from 'vitest'
import { deckAreaMin } from '../../src/renderer/src/panelSizes'
import { keyLabel } from '../../src/renderer/src/panelFit'
import { DEFAULT_ARRANGEMENT } from '../../src/renderer/src/layout'

test('a pad mode key uses its short name when the full one will not fit', () => {
  expect(keyLabel('BEAT JUMP', 'JUMP', 90, 12).text).toBe('BEAT JUMP')
  const narrow = keyLabel('BEAT JUMP', 'JUMP', 44, 12)
  expect(narrow.text).toBe('JUMP')
  // The words always fit inside the key.
  expect(narrow.text.length * 0.64 * narrow.font).toBeLessThanOrEqual(44 - 8)
})

test('the deck area keeps room for its tallest column, and hidden panels take none', () => {
  // Deck and pads over each other is the tallest column by default.
  expect(deckAreaMin(DEFAULT_ARRANGEMENT)).toBe(330 + 10 + 160)
  expect(deckAreaMin({ ...DEFAULT_ARRANGEMENT, hidden: ['pads-a', 'pads-b'] })).toBe(380)
})
