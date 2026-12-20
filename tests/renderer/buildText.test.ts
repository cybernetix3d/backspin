import { describe, expect, it } from 'vitest'
import type { BuildView } from '../../src/controller/build'
import { buildCountdown, buildName } from '../../src/renderer/src/buildText'
import { BUILD_PADS } from '../../src/shared/build'

// At 120 BPM a bar is 2 seconds.
const BPM = 120
const armed = (pad: number, startSec: number, dropSec: number, building = false): BuildView => ({
  drops: [{ sec: dropSec, marked: false }],
  armed: { pad, startSec, dropSec, recipe: BUILD_PADS[pad] },
  building
})

describe('buildName', () => {
  it('names each pad by its kind and length in bars', () => {
    expect(BUILD_PADS.map(buildName)).toEqual([
      'BUILD 8',
      'RISER 8',
      'ROLL 8',
      'WASH 8',
      'BUILD 16',
      'RISER 16',
      'ROLL 16',
      'WASH 16'
    ])
  })
})

describe('buildCountdown', () => {
  it('says nothing when no build is armed', () => {
    expect(buildCountdown({ drops: [], armed: null, building: false }, 10, BPM)).toBeNull()
  })

  it('uses the programmed name and length on the pad and while counting down', () => {
    const recipe = { ...BUILD_PADS[1], name: 'Lift', bars: 4 }
    const view = { drops: [], armed: { pad: 0, startSec: 100, dropSec: 108, recipe }, building: false }
    expect(buildName(recipe)).toBe('Lift 4')
    expect(buildCountdown(view, 98, BPM)).toBe('Lift 4 · starts in 1 bar')
    expect(buildCountdown(view, 104, BPM)).toBe('Lift · 2 bars')
  })

  it('counts the bars until the build starts', () => {
    // Starts at 100 s, 12 s away: 6 bars.
    expect(buildCountdown(armed(0, 100, 116), 88, BPM)).toBe('BUILD 8 · starts in 6 bars')
    // Part of a bar still counts as one.
    expect(buildCountdown(armed(5, 100, 132), 98.5, BPM)).toBe('RISER 16 · starts in 1 bar')
  })

  it('counts the bars to the drop once the build plays', () => {
    // 6 s to the drop: 3 bars.
    expect(buildCountdown(armed(0, 100, 116, true), 110, BPM)).toBe('BUILD · 3 bars')
    expect(buildCountdown(armed(3, 100, 116, true), 115.2, BPM)).toBe('WASH · 1 bar')
  })

  it('counts to the drop when the playhead is past the start before the engine says so', () => {
    expect(buildCountdown(armed(2, 100, 116), 100.5, BPM)).toBe('ROLL · 8 bars')
  })
})
