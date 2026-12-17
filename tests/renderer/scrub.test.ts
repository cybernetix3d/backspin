import { describe, expect, it } from 'vitest'
import type { EngineCommand } from '../../src/shared/types'
import { Scrub, scrubSeconds, zoomSpan } from '../../src/renderer/src/scrub'

describe('zoomSpan', () => {
  it('shows 8 seconds at normal speed, more when faster, less when slower', () => {
    expect(zoomSpan(1)).toBe(8)
    expect(zoomSpan(1.1)).toBeCloseTo(8.8)
    expect(zoomSpan(0.5)).toBe(4)
  })

  it('stays within 2 and 32 seconds', () => {
    expect(zoomSpan(100)).toBe(32)
    expect(zoomSpan(0)).toBe(2)
  })
})

describe('scrubSeconds', () => {
  it('moves the audio 1:1 with the waveform', () => {
    // 800 px wide showing 8 s is 100 px a second: 50 px is half a second.
    expect(scrubSeconds(-50, 800, 1)).toBeCloseTo(0.5)
  })

  it('pulls the track back when dragged right', () => {
    expect(scrubSeconds(50, 800, 1)).toBeCloseTo(-0.5)
  })

  it('follows the zoom at other speeds', () => {
    expect(scrubSeconds(-80, 800, 1.25)).toBeCloseTo(1)
  })

  it('does nothing without a width', () => {
    expect(scrubSeconds(50, 0, 1)).toBe(0)
  })
})

describe('Scrub', () => {
  const setup = (): { scrub: Scrub; sent: EngineCommand[] } => {
    const sent: EngineCommand[] = []
    return { scrub: new Scrub(1, (cmd) => sent.push(cmd)), sent }
  }

  it('leaves the track alone on a plain click', () => {
    const { scrub, sent } = setup()
    scrub.down(100)
    scrub.move(101, 800, 1)
    scrub.up()
    expect(sent).toEqual([])
  })

  it('scratches once the pointer has moved, counting the whole move', () => {
    const { scrub, sent } = setup()
    scrub.down(100)
    scrub.move(60, 800, 1)
    scrub.move(40, 800, 1)
    scrub.up()
    expect(sent.map((c) => c.type)).toEqual([
      'scratchStart',
      'scratchMove',
      'scratchMove',
      'scratchEnd'
    ])
    const moved = sent.reduce((sum, c) => sum + (c.type === 'scratchMove' ? c.seconds : 0), 0)
    expect(moved).toBeCloseTo(0.6)
    expect(sent.every((c) => 'deck' in c && c.deck === 1)).toBe(true)
  })

  it('ignores moves without a press, and ends only once', () => {
    const { scrub, sent } = setup()
    scrub.move(500, 800, 1)
    scrub.down(0)
    scrub.move(10, 800, 1)
    scrub.up()
    scrub.up()
    scrub.move(200, 800, 1)
    expect(sent.map((c) => c.type)).toEqual(['scratchStart', 'scratchMove', 'scratchEnd'])
  })
})

describe('waveform zoom', () => {
  it('steps in and out through the zooms and stops at the ends', async () => {
    const { zoomStep } = await import('../../src/renderer/src/scrub')
    expect(zoomStep(8, -1)).toBe(4)
    expect(zoomStep(8, 1)).toBe(16)
    expect(zoomStep(2, -1)).toBe(2)
    expect(zoomStep(32, 1)).toBe(32)
    expect(zoomStep(7, 1)).toBe(16) // an odd value starts from the usual zoom
  })

  it('zooming in makes the same drag move less of the track', () => {
    expect(scrubSeconds(-100, 1000, 1, 4)).toBeCloseTo(0.4)
    expect(scrubSeconds(-100, 1000, 1, 16)).toBeCloseTo(1.6)
  })
})
