import { beforeEach, describe, expect, test } from 'vitest'
import { shiftGrid } from '../../src/audio/beatgrid'
import { BuildControl, type SavedDrops } from '../../src/controller/build'
import { BUILD_PADS } from '../../src/shared/build'
import type { DeckState, EngineCommand } from '../../src/shared/types'

const grid = { bpm: 120, firstBeatSec: 0 }
const none: SavedDrops = { marks: [], rejected: [] }
const deck = (positionSec: number): DeckState => ({
  loaded: true, playing: true, positionSec, durationSec: 300, cueSec: 0, rate: 1,
  scratching: false, looping: false, loopStartSec: 0, loopEndSec: 0, level: 0, keyLock: false, keyShift: 0
})

let sent: EngineCommand[]
let saved: SavedDrops[]
let noDrop: number[]
let b: BuildControl
const builds = (): Extract<EngineCommand, { type: 'build' }>[] =>
  sent.filter((c) => c.type === 'build') as never

beforeEach(() => {
  sent = []
  saved = []
  noDrop = []
  b = new BuildControl((c) => sent.push(c))
  b.onSaved = (_d, s) => saved.push(s)
  b.onNoDrop = (d) => noDrop.push(d)
  b.setTrack(0, grid, [64, 160], none)
  b.setTrack(1, grid, [64, 160], none)
})

describe('arming', () => {
  test('arms the next drop and sends one build', () => {
    b.press(0, 0, false, 30)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      type: 'build', deck: 0, dropSec: 64, startSec: 48, recipe: BUILD_PADS[0],
      grid: { firstBeatSec: 0, bpm: 120 }
    })
    expect(b.view(0).armed).toEqual({ pad: 0, startSec: 48, dropSec: 64, recipe: BUILD_PADS[0] })
  })

  test('editing a shared pad takes effect on the next press, leaving the other deck armed', () => {
    const recipe = { ...BUILD_PADS[3], name: 'Drift', bars: 4 }
    b.setRecipe(0, recipe)
    b.press(0, 0, false, 30)
    b.setRecipe(0, BUILD_PADS[5])
    b.press(1, 0, false, 30)
    expect(builds()).toHaveLength(2)
    expect(builds()[0]).toMatchObject({ deck: 0, recipe, startSec: 56 })
    expect(builds()[1]).toMatchObject({ deck: 1, recipe: BUILD_PADS[5], startSec: 32 })
    expect(b.view(0).armed?.recipe).toEqual(recipe)
    expect(b.litPad(0, 0)).toBe(0)
    expect(b.litPad(0, 250)).toBe(-1)
    b.onState([deck(40), deck(40)])
    expect(b.litPad(0, 250)).toBe(-1)
    expect(b.litPad(1, 250)).toBe(0)
    b.onState([deck(64), deck(64)])
    expect(b.litPad(1, 500)).toBe(-1)
  })

  test('16-bar pad starts 32 s early', () => {
    b.press(0, 4, false, 10)
    expect(builds()[0].startSec).toBe(32)
  })

  test('joins part-way when late', () => {
    b.press(0, 4, false, 60)
    expect(builds()[0]).toMatchObject({ dropSec: 64, startSec: 32 })
  })

  test('ignores a drop less than half a bar ahead', () => {
    b.press(0, 0, false, 63.5)
    expect(builds()[0].dropSec).toBe(160)
  })

  test('pressing the armed pad cancels softly', () => {
    b.press(0, 0, false, 30)
    b.press(0, 0, false, 31)
    expect(sent.at(-1)).toEqual({ type: 'buildOff', deck: 0, soft: true })
    expect(b.view(0).armed).toBeNull()
  })

  test('another pad swaps, same drop', () => {
    b.press(0, 0, false, 30)
    b.press(0, 5, false, 31)
    expect(builds()).toHaveLength(2)
    expect(builds()[1]).toMatchObject({ dropSec: 64, startSec: 32, recipe: BUILD_PADS[5] })
    expect(b.view(0).armed?.pad).toBe(5)
  })

  test('a pad pressed just after the drop arms the next one', () => {
    b.press(0, 0, false, 30)
    // The engine has cut, but the controller has not heard yet.
    b.press(0, 5, false, 64.3)
    expect(builds()[1]).toMatchObject({ dropSec: 160, recipe: BUILD_PADS[5] })
    expect(b.view(0).armed?.dropSec).toBe(160)
  })

  test('no grid or no drop ahead', () => {
    b.press(0, 0, false, 170)
    b.setTrack(1, null, [64], none)
    b.press(1, 0, false, 30)
    expect(noDrop).toEqual([0, 1])
    expect(sent).toEqual([])
  })
})

describe('marking', () => {
  test('shift marks the nearest beat', () => {
    // Beats every 0.5 s, bars every 2 s: the nearest bar would be 98.
    b.press(0, 0, true, 97.3)
    expect(b.view(0).drops).toContainEqual({ sec: 97.5, marked: true })
    expect(saved.at(-1)).toEqual({ marks: [97.5], rejected: [] })
  })

  test('shift on a found drop rejects it, and it stays rejected', () => {
    b.press(0, 0, true, 64.4)
    expect(b.view(0).drops.map((f) => f.sec)).toEqual([160])
    expect(saved.at(-1)).toEqual({ marks: [], rejected: [64] })
    b.setTrack(0, grid, [64, 160], saved.at(-1)!)
    expect(b.view(0).drops.map((f) => f.sec)).toEqual([160])
  })

  test('shift on a mark deletes it', () => {
    b.press(0, 0, true, 101.3)
    b.press(0, 0, true, 101.9)
    expect(b.view(0).drops.map((f) => f.sec)).toEqual([64, 160])
    expect(saved.at(-1)).toEqual({ marks: [], rejected: [] })
  })

  test('a mark near a found drop replaces it', () => {
    b.setTrack(0, grid, [64, 160], { marks: [66], rejected: [] })
    expect(b.view(0).drops).toEqual([
      { sec: 66, marked: true },
      { sec: 160, marked: false }
    ])
  })

  test('a rejected drop stays hidden when found again a beat away', () => {
    b.press(0, 0, true, 64.4)
    b.setFound(0, grid, [64.5, 160])
    expect(b.view(0).drops.map((f) => f.sec)).toEqual([160])
  })

  test('a rejected drop stays hidden when found again within a bar, and shows past it', () => {
    b.press(0, 0, true, 64.4)
    b.setFound(0, grid, [64.9, 160])
    expect(b.view(0).drops.map((f) => f.sec)).toEqual([160])
    // 3 beats away: more than half a bar, still within one.
    b.setFound(0, grid, [65.5, 160])
    expect(b.view(0).drops.map((f) => f.sec)).toEqual([160])
    b.setFound(0, grid, [66.5, 160])
    expect(b.view(0).drops.map((f) => f.sec)).toEqual([66.5, 160])
  })

  test('a grid shift that moves the armed drop cancels the build softly', () => {
    b.press(0, 0, false, 30)
    sent = []
    b.setFound(0, grid, [64.5, 160])
    expect(sent).toEqual([{ type: 'buildOff', deck: 0, soft: true }])
    expect(b.view(0).armed).toBeNull()
  })

  test('a grid shift that leaves the armed drop where it was keeps the build', () => {
    b.press(0, 0, false, 30)
    sent = []
    b.setFound(0, { bpm: 120, firstBeatSec: 0, firstBarSec: 0.5 }, [64, 160])
    expect(sent).toEqual([])
    expect(b.view(0).armed).toEqual({ pad: 0, startSec: 48, dropSec: 64, recipe: BUILD_PADS[0] })
  })

  test('a grid shift shows marks on the nearest beat, and keeps them as placed', () => {
    b.setTrack(0, grid, [], { marks: [97.5], rejected: [] })
    // Half a beat later: the beats now fall on the quarter seconds.
    b.setFound(0, { bpm: 120, firstBeatSec: 0.25, firstBarSec: 0.25 }, [])
    expect(b.view(0).drops).toEqual([{ sec: 97.75, marked: true }])
    expect(saved).toEqual([])
  })

  test('a one-beat grid shift leaves marks where they are', () => {
    b.setTrack(0, grid, [], { marks: [97.5], rejected: [] })
    b.setFound(0, { bpm: 120, firstBeatSec: 0, firstBarSec: 0.5 }, [])
    expect(b.view(0).drops).toEqual([{ sec: 97.5, marked: true }])
  })

  test('a mark is back where it was after a half-beat shift there and back', () => {
    b.setTrack(0, grid, [], none)
    b.press(0, 0, true, 10)
    const there = shiftGrid({ ...grid, firstBarSec: 0 }, 0.5)
    b.setFound(0, there, [])
    b.setFound(0, shiftGrid(there, -0.5), [])
    expect(b.view(0).drops).toEqual([{ sec: 10, marked: true }])
    expect(saved.at(-1)).toEqual({ marks: [10], rejected: [] })
  })

  test('a mark shown on a shifted grid can be taken away', () => {
    b.setTrack(0, grid, [], { marks: [10], rejected: [] })
    b.setFound(0, { bpm: 120, firstBeatSec: 0.25, firstBarSec: 0.25 }, [])
    b.press(0, 0, true, 10.3)
    expect(b.view(0).drops).toEqual([])
    expect(saved.at(-1)).toEqual({ marks: [], rejected: [] })
  })

  test('saved marks show on the nearest beat of the grid they load with', () => {
    b.setTrack(0, grid, [], { marks: [97.3], rejected: [] })
    expect(b.view(0).drops).toEqual([{ sec: 97.5, marked: true }])
  })

  test('throwing out the armed drop cancels the build softly', () => {
    b.press(0, 0, false, 30)
    sent = []
    b.press(0, 0, true, 64.2)
    expect(sent).toEqual([{ type: 'buildOff', deck: 0, soft: true }])
    expect(b.view(0).armed).toBeNull()
    // A mark put down after is not armed by itself.
    b.press(0, 0, true, 63)
    expect(b.view(0).drops.map((f) => f.sec)).toEqual([63, 160])
    expect(sent).toHaveLength(1)
    expect(b.view(0).armed).toBeNull()
  })

  test('taking away the armed mark moves the build to a mark close after it', () => {
    b.setTrack(0, grid, [64, 160], { marks: [64, 67], rejected: [] })
    b.press(0, 2, false, 30)
    b.setRecipe(2, BUILD_PADS[5])
    sent = []
    b.press(0, 0, true, 64.2)
    expect(sent).toHaveLength(1)
    expect(builds()[0]).toMatchObject({ recipe: BUILD_PADS[2], dropSec: 67, startSec: 51 })
    expect(b.view(0).armed).toEqual({ pad: 2, startSec: 51, dropSec: 67, recipe: BUILD_PADS[2] })
  })
})

describe('after arming', () => {
  test('disarms when the drop passes, including a jump past it', () => {
    b.press(0, 0, false, 30)
    b.onState([deck(50), deck(0)])
    expect(b.view(0).building).toBe(true)
    expect(b.view(0).armed).not.toBeNull()
    b.onState([deck(64.01), deck(0)])
    expect(b.view(0).armed).toBeNull()
    expect(b.view(0).building).toBe(false)
  })

  test('loading a track on an armed deck sends buildOff and leaves the other deck', () => {
    b.press(0, 0, false, 30)
    b.press(1, 1, false, 30)
    sent = []
    b.setTrack(0, grid, [64], none)
    expect(sent).toEqual([{ type: 'buildOff', deck: 0, soft: false }])
    expect(b.view(0).armed).toBeNull()
    expect(b.view(1).armed).not.toBeNull()
  })
})
