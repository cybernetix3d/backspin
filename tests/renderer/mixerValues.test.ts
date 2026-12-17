import { expect, test } from 'vitest'
import * as v from '../../src/renderer/src/mixerValues'

test('values read the way they do on the hardware', () => {
  expect([0, 0.5, 1].map(v.trimText)).toEqual(['-∞', '0 dB', '+9.0 dB'])
  expect([0, 0.49, 1].map(v.eqText)).toEqual(['Kill', '0 dB', '+6.0 dB'])
  expect([0, 0.5, 1].map(v.filterText)).toEqual(['Low 100%', 'Off', 'Hi 100%'])
  expect([0, 0.5, 1].map(v.crossfaderText)).toEqual(['A 100%', 'Centre', 'B 100%'])
  expect([0, 0.5, 1].map(v.headphoneMixText)).toEqual(['Cue', '50% cue', 'Master'])
  expect([0, 0.75, 1].map(v.faderText)).toEqual(['Off', '75%', '100%'])
})
