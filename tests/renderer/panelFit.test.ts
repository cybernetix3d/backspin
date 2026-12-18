import { expect, test } from 'vitest'
import { deckAreaMin, FOLDED_H, stageRows } from '../../src/renderer/src/panelSizes'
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

test('the library fills what the decks leave, at any size', () => {
  // Under 1fr in all, a grid leaves the rest of the height empty.
  for (const top of [0.12, 0.4, 0.85]) {
    const { stage } = stageRows('compact', top, true, DEFAULT_ARRANGEMENT)
    const shares = [...stage.matchAll(/([\d.]+)fr/g)].map((m) => Number(m[1]))
    expect(shares).toHaveLength(2)
    for (const share of shares) expect(share).toBeGreaterThanOrEqual(1)
    expect(shares[0] / (shares[0] + shares[1])).toBeCloseTo(top, 2)
  }
})

test('a folded library leaves only its row of tabs', () => {
  const { stage } = stageRows('full', 0.74, false, DEFAULT_ARRANGEMENT)
  expect(stage.endsWith(`, 1fr) ${FOLDED_H}px`)).toBe(true)
})
