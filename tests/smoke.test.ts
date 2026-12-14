import { expect, test } from 'vitest'
import { AUDIO_EXTENSIONS } from '../src/shared/types'

test('test runner works and shared code is importable', () => {
  expect(1 + 1).toBe(2)
  expect(AUDIO_EXTENSIONS).toContain('mp3')
})
