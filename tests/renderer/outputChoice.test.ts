import { expect, test } from 'vitest'
import { saveOutput, savedOutput } from '../../src/renderer/src/outputChoice'

function storage(): Storage {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k)
  } as Storage
}

test('with nothing picked the output is automatic', () => {
  expect(savedOutput(storage())).toBeNull()
})

test('a picked output is remembered, and Automatic forgets it', () => {
  const s = storage()
  saveOutput('Speakers (Realtek(R) Audio)', s)
  expect(savedOutput(s)).toBe('Speakers (Realtek(R) Audio)')
  saveOutput(null, s)
  expect(savedOutput(s)).toBeNull()
})
