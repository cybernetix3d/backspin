import { expect, test } from 'vitest'
import { MixerState } from '../../src/controller/mixer'
import { Performance } from '../../src/controller/performance'
import type { DeckState, EngineCommand, HotCue } from '../../src/shared/types'
import { formatTime } from '../../src/renderer/src/useFrame'

const stopped: DeckState = {
  loaded: true,
  playing: false,
  positionSec: 10.2,
  durationSec: 300,
  cueSec: 0,
  rate: 1,
  scratching: false,
  looping: false,
  loopStartSec: 0,
  loopEndSec: 0,
  level: 0,
  keyLock: false,
  keyShift: 0
}

test('the cue editor shares pad state and saves edits without switching modes or triggering playback', () => {
  const sent: EngineCommand[] = []
  const p = new Performance((c) => sent.push(c), new MixerState(null))
  const grid = { bpm: 120, firstBeatSec: 0 }
  p.trackLoaded(0, grid, Array<null>(8).fill(null))
  p.onState([stopped, stopped])
  p.setPadMode(0, 'beatjump')
  p.setShift(0, true)
  const saves: (HotCue | null)[][] = []
  p.onHotCues = (_, cues) => saves.push(cues)
  const point = { sec: 8, color: '#ff00ff', name: 'Mix in' }
  p.addHotCue(0, 0, point)
  p.addHotCue(0, 0)
  p.addHotCue(0, 1)
  p.renameHotCue(0, 0, '  Vocal  ')
  expect(saves).toHaveLength(3)
  expect(saves[0][0]).toEqual(point)
  expect(saves[0][1]).toBeNull()
  expect(saves[2][0]).toEqual({ ...point, name: 'Vocal' })
  expect(saves[2][1]?.sec).toBe(10.2)
  expect(p.decks[0].padMode).toBe('beatjump')
  expect(sent.filter((c) => c.type === 'hotCue')).toEqual([])
  p.goToHotCue(0, 0)
  expect(sent.at(-1)).toEqual({ type: 'setCue', deck: 0, seconds: 8 })
  p.onState([{ ...stopped, playing: true }, stopped])
  p.goToHotCue(0, 0)
  expect(sent.at(-1)).toMatchObject({ type: 'hotCue', deck: 0, seconds: 8, grid: { beatSec: 0.5 } })
  p.clearHotCue(0, 0)
  expect(p.decks[0].hotCues[0]).toBeNull()
  expect(saves[2][0]?.name).toBe('Vocal')
})

test('applies four suggestions in one save and skips a pad just set on the controller', () => {
  const p = new Performance(() => {}, new MixerState(null))
  p.trackLoaded(0, null, Array<null>(8).fill(null))
  p.onState([stopped, stopped])
  p.pad(0, 'hotcue', 1, true)
  let saves = 0
  p.onHotCues = () => saves++
  const suggestions = [1, 20, 240, 290].map((sec) => ({ sec, color: null, name: '' }))
  p.addMixCues(0, suggestions)
  p.addMixCues(0, suggestions)
  expect(saves).toBe(1)
  expect(p.decks[0].hotCues.slice(0,4).map((cue) => cue?.sec)).toEqual([1,10.2,240,290])
})

test('cue times carry the rounded seconds into the next minute', () => {
  expect(formatTime(59.995)).toBe('1:00.0')
  expect(formatTime(9.995)).toBe('0:10.0')
})
