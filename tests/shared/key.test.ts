import { expect, test } from 'vitest'
import { keyAtRate, keyName, keysMatch, parseKey, wheelName } from '../../src/shared/key'

const k = (name: string): number => parseKey(name) ?? -1

test.each([
  ['Am', '8A'],
  ['C', '8B'],
  ['G', '9B'],
  ['Em', '9A'],
  ['F#m', '11A'],
  ['Dbm', '12A'],
  ['Abm', '1A'],
  ['B', '1B'],
  ['E', '12B'],
  ['F', '7B']
])('%s is %s on the wheel', (name, wheel) => {
  expect(wheelName(k(name))).toBe(wheel)
  expect(keyName(k(name))).toBe(name)
  expect(parseKey(wheel)).toBe(k(name))
})

test('reads the ways tags write keys', () => {
  for (const t of ['Am', 'a minor', 'Amin', '8A', '08a', '1m', ' Am '])
    expect(parseKey(t)).toBe(k('Am'))
  for (const t of ['Bb', 'A#', 'B♭ major', '6B']) expect(parseKey(t)).toBe(k('Bb'))
  for (const t of ['', 'H', '13A', 'All', 'o']) expect(parseKey(t)).toBeNull()
})

test('matching keys are the same, next door, or the relative', () => {
  const am = k('Am')
  const good = Array.from({ length: 24 }, (_, i) => i).filter((i) => keysMatch(am, i))
  expect(good.map(wheelName).sort()).toEqual(['7A', '8A', '8B', '9A'])
  expect(keysMatch(k('12A'), k('1A'))).toBe(true)
})

test('playing faster raises the key', () => {
  expect(keyName(keyAtRate(k('Am'), 1.06))).toBe('Bbm')
  expect(keyName(keyAtRate(k('C'), 0.94))).toBe('B')
  expect(keyAtRate(k('Am'), 1.02)).toBe(k('Am'))
})
