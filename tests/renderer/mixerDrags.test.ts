import { expect, test } from 'vitest'
import { MixerState } from '../../src/controller/mixer'
import { mixerDrags } from '../../src/renderer/src/mixerParts'
import type { Session } from '../../src/renderer/src/session'

test('dragging a knob on screen with no controller leaves the faders up', () => {
  const mixer = new MixerState(null)
  const { channelDrag, sharedDrag } = mixerDrags({ mixer } as unknown as Session)
  channelDrag(0, 'filter', 100).change(0.6)
  sharedDrag('fxDepth', 100, 'up').change(0.4)
  expect(mixer.positions.channels.map((c) => c.fader)).toEqual([1, 1])
  expect(mixer.positions.channels[0].filter).toBe(0.6)
  expect(mixer.positions.fxDepth).toBe(0.4)
})
