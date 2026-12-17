import { describe, expect, it } from 'vitest'
import { dragged } from '../../src/renderer/src/drag'

describe('dragged', () => {
  it('turns up when the pointer moves up, for knobs and channel faders', () => {
    // 50 pixels up at 2 pixels a unit over a 100-unit span is a quarter.
    expect(dragged(0.5, -50, 2, 100, 'up')).toBeCloseTo(0.75)
  })

  it('turns up when the pointer moves down, for the tempo fader', () => {
    expect(dragged(0.5, 50, 2, 100, 'down')).toBeCloseTo(0.75)
  })

  it('turns up when the pointer moves right, for the crossfader', () => {
    expect(dragged(0.5, 25, 1, 100, 'right')).toBeCloseTo(0.75)
  })

  it('stops at the ends', () => {
    expect(dragged(0.9, -1000, 1, 100, 'up')).toBe(1)
    expect(dragged(0.1, 1000, 1, 100, 'up')).toBe(0)
  })

  it('does not move on a click with no travel', () => {
    expect(dragged(0.3, 0, 1.5, 100, 'up')).toBe(0.3)
  })
})
