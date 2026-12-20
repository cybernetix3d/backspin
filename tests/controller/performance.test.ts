import { beforeEach, describe, expect, test } from 'vitest'
import { MixerState } from '../../src/controller/mixer'
import { FX_HOLD_MS, Performance } from '../../src/controller/performance'
import type { DeckState, EngineCommand, EngineState } from '../../src/shared/types'

const none = Array<null>(8).fill(null)
const deck = (over: Partial<DeckState> = {}): DeckState => ({
  loaded: true, playing: true, positionSec: 10, durationSec: 300, cueSec: 0, rate: 1,
  scratching: false, looping: false, loopStartSec: 0, loopEndSec: 0, level: 0, keyLock: false, keyShift: 0, ...over
})
const st = (a: Partial<DeckState> = {}, b: Partial<DeckState> = {}): EngineState => [deck(a), deck(b)]

let sent: EngineCommand[]
let mixer: MixerState
let p: Performance
const last = <T extends EngineCommand['type']>(type: T, on?: number): Extract<EngineCommand, { type: T }> =>
  sent.filter((c) => c.type === type && (on === undefined || ('deck' in c && c.deck === on))).at(-1) as never

beforeEach(() => {
  sent = []
  mixer = new MixerState(null)
  p = new Performance((c) => sent.push(c), mixer)
  mixer.onChange = () => p.mixerChanged()
  p.trackLoaded(0, { bpm: 120, firstBeatSec: 0 }, none)
  p.trackLoaded(1, { bpm: 126, firstBeatSec: 0.1 }, none)
  p.onState(st())
  sent = []
})

describe('Beat Sync', () => {
  test('matches tempo and lines the beats up', () => {
    const s = st({ positionSec: 10.13 }, { positionSec: 20.2 })
    p.onState(s)
    p.toggleSync(1)
    expect(last('setRate', 1).rate).toBeCloseTo(120 / 126, 9)
    const after = 20.2 + last('shift').seconds
    const mine = ((after - 0.1) * 126) / 60
    const theirs = (10.13 * 120) / 60
    expect(Math.abs(mine - theirs - Math.round(mine - theirs))).toBeLessThan(1e-9)
    expect(Math.abs(last('shift').seconds)).toBeLessThanOrEqual(30 / 126 + 1e-9)
  })

  test('an already aligned deck avoids restarting the audio ramp', () => {
    p.trackLoaded(1, { bpm: 120, firstBeatSec: 0 }, none)
    p.onState(st({}, { positionSec: 10.00001 }))
    p.toggleSync(1)
    expect(last('shift')).toBeUndefined()
  })

  test('both decks starting in one update sends only one phase correction', () => {
    p.onState(st({ playing: false }, { playing: false }))
    p.toggleSync(1)
    p.onState(st())
    expect(sent.filter((c) => c.type === 'shift')).toHaveLength(1)
    expect(last('shift').deck).toBe(1)
  })

  test('the engine receives the master beat in follower track time at double tempo', () => {
    p.trackLoaded(0, { bpm: 87, firstBeatSec: 0 }, none)
    p.trackLoaded(1, { bpm: 174, firstBeatSec: 0.1 }, none)
    p.toggleSync(1)
    expect(last('shift', 1).syncBeatSec).toBeCloseTo(60 / 87, 9)
  })

  test('defers sync until a sub-beat loop exits, then corrects even a small jump', () => {
    p.trackLoaded(1, { bpm: 120, firstBeatSec: 0 }, none)
    p.onState(st({}, { looping: true, loopStartSec: 10, loopEndSec: 10.125, positionSec: 10.02 }))
    p.toggleSync(1)
    expect(last('shift')).toBeUndefined()
    p.onState(st({}, { positionSec: 10.02 }))
    expect(last('shift', 1).seconds).toBeCloseTo(-0.02, 9)
  })

  test('Smart Fader defers its initial alignment while a deck is being scratched', () => {
    mixer.handle({ type: 'sharedKnob', knob: 'crossfader', value: 0 })
    p.onState(st({}, { scratching: true }))
    p.toggleSmartFader()
    expect(last('shift')).toBeUndefined()
    p.onState(st())
    expect(last('shift', 1).seconds).toBeCloseTo(0.1, 9)
  })

  test('follows the other deck, and ignores its own fader until let go and picked up', () => {
    p.toggleSync(1)
    p.tempo(0, 1) // deck A to +10%
    expect(last('setRate', 1).rate).toBeCloseTo(132 / 126, 9)
    p.tempo(1, 0)
    expect(last('setRate', 1).rate).toBeCloseTo(132 / 126, 9)
    p.toggleSync(1)
    p.tempo(1, 0.1) // far from the tempo in use: nothing jumps
    expect(last('setRate', 1).rate).toBeCloseTo(132 / 126, 9)
    p.tempo(1, 0.9) // moved across it
    expect(last('setRate', 1).rate).toBeCloseTo(1.08, 9)
  })

  test('87 and 174 count as the same beat', () => {
    p.trackLoaded(0, { bpm: 174, firstBeatSec: 0 }, none)
    p.trackLoaded(1, { bpm: 87, firstBeatSec: 0 }, none)
    p.toggleSync(1)
    expect(last('setRate', 1).rate).toBeCloseTo(1, 9)
  })

  test('does nothing without a known tempo', () => {
    p.trackLoaded(1, null, none)
    sent = []
    p.toggleSync(1)
    expect(p.decks[1].synced).toBe(false)
    expect(sent).toEqual([])
  })
})

describe('pads and loops', () => {
  test('an empty hot cue pad saves the nearest beat, a full one jumps, shift clears', () => {
    const saves: unknown[] = []
    p.onHotCues = (d, cues) => saves.push([d, cues[2]?.sec])
    p.onState(st({ positionSec: 10.1 }))
    p.pad(0, 'hotcue', 2, true)
    expect(saves).toEqual([[0, 10]])
    p.pad(0, 'hotcue', 2, true)
    expect(last('hotCue').seconds).toBe(10)
    p.pad(0, 'hotcue', 2, true, true)
    expect(p.decks[0].hotCues[2]).toBeNull()
  })

  test('a full hot cue on a stopped deck plays only while held (Gate when paused)', () => {
    p.onState(st({ playing: false, positionSec: 10.1 }))
    p.pad(0, 'hotcue', 0, true) // saves
    p.pad(0, 'hotcue', 0, false)
    expect(last('cueUp', 0)).toBeUndefined()
    p.pad(0, 'hotcue', 0, true)
    expect(last('hotCue')).toMatchObject({ seconds: 10.1, gate: true })
    p.pad(0, 'hotcue', 0, false)
    expect(last('cueUp', 0)).toBeDefined()
  })

  test('a full hot cue on a playing deck jumps in time and keeps playing', () => {
    p.onState(st({ positionSec: 10.1 }))
    p.pad(0, 'hotcue', 1, true)
    p.pad(0, 'hotcue', 1, true)
    expect(last('hotCue')).toMatchObject({ gate: false, grid: { firstBeatSec: 0, beatSec: 0.5 } })
    p.pad(0, 'hotcue', 1, false)
    expect(last('cueUp', 0)).toBeUndefined()
  })

  test('a stopped deck saves its exact spot', () => {
    p.onState(st({ playing: false, positionSec: 10.1 }))
    p.pad(0, 'hotcue', 0, true)
    expect(p.decks[0].hotCues[0]).toEqual({ sec: 10.1, color: null, name: '' })
  })

  test('beat jump, beat loop and loop halving count in beats', () => {
    p.pad(0, 'beatjump', 4, true)
    expect(last('shift').seconds).toBeCloseTo(-2, 9)
    p.pad(0, 'beatloop', 4, true)
    expect(last('loop')).toEqual({ type: 'loop', deck: 0, startSec: 10, endSec: 12 })
    p.onState(st({ looping: true, loopStartSec: 10, loopEndSec: 12 }))
    expect(p.activeLoopPad(0)).toBe(4)
    p.loopScale(0, 0.5)
    expect(last('loop').endSec).toBe(11)
    p.loopToggle(0)
    expect(last('loopOff').deck).toBe(0)
  })
})

describe('effects and Smart buttons', () => {
  test('Beat FX only reaches the chosen deck, and a held pad wins', () => {
    p.fxDeck(1, false)
    p.fxToggle()
    expect(last('fx', 0).fx.kind).toBe('echo')
    expect(sent.some((c) => c.type === 'fx' && c.deck === 1 && c.fx.kind !== null)).toBe(false)
    p.pad(0, 'padfx', 3, true)
    expect(last('fx', 0).fx.kind).toBe('reverb')
    p.pad(0, 'padfx', 3, false)
    expect(last('fx', 0).fx.kind).toBe('echo')
    p.fxToggle()
    expect(last('fx', 0).fx.kind).toBeNull()
  })

  test('letting go of the newest pad FX falls back to one still held', () => {
    p.pad(0, 'padfx', 3, true)
    p.pad(0, 'padfx', 6, true)
    expect(last('fx', 0).fx.kind).toBe('flanger')
    p.pad(0, 'padfx', 6, false)
    expect(last('fx', 0).fx.kind).toBe('reverb')
    p.pad(0, 'padfx', 3, false)
    expect(last('fx', 0).fx.kind).toBeNull()
  })

  test('Beat FX ON: a tap latches, a hold works only while held', () => {
    p.fxPress(true, 1000)
    p.fxPress(false, 1100)
    expect(p.fx.on).toBe(true)
    p.fxPress(true, 2000)
    p.fxPress(false, 2100)
    expect(p.fx.on).toBe(false)
    p.fxPress(true, 3000)
    expect(last('fx', 0).fx.kind).toBe('echo')
    p.fxPress(false, 3000 + FX_HOLD_MS)
    expect(p.fx.on).toBe(false)
    expect(last('fx', 0).fx.kind).toBeNull()
  })

  test('Smart Fader glides both tempos from one track to the other', () => {
    mixer.handle({ type: 'sharedKnob', knob: 'crossfader', value: 0 })
    p.toggleSmartFader()
    expect(mixer.positions.smartFader).toBe(true)
    expect(last('setRate', 1).rate).toBeCloseTo(120 / 126, 9)
    mixer.handle({ type: 'sharedKnob', knob: 'crossfader', value: 1 })
    expect(last('setRate', 0).rate).toBeCloseTo(126 / 120, 9)
    expect(last('setRate', 1).rate).toBeCloseTo(1, 9)
    p.toggleSmartFader()
    expect(mixer.positions.smartFader).toBe(false)
  })
})

describe('build pads', () => {
  test('PAD FX 2 arms on press, stays armed on release and cancels on a second press', () => {
    p.builds.setTrack(0, { bpm: 120, firstBeatSec: 0 }, [64], { marks: [], rejected: [] })
    p.pad(0, 'padfx2', 0, true)
    p.pad(0, 'padfx2', 0, false)
    expect(last('build', 0)).toMatchObject({ type: 'build', dropSec: 64 })
    expect(p.builds.view(0).armed?.pad).toBe(0)
    p.pad(0, 'padfx2', 0, true)
    expect(last('buildOff', 0)).toMatchObject({ soft: true })
  })

  test('SHIFT + PAD FX 2 pad toggles a drop mark without arming', () => {
    p.builds.setTrack(0, { bpm: 120, firstBeatSec: 0 }, [], { marks: [], rejected: [] })
    p.pad(0, 'padfx2', 1, true, true)
    expect(p.builds.view(0).drops).toEqual([{ sec: 10, marked: true }])
    p.pad(0, 'padfx2', 1, false)
    p.toggleShiftLatch(0)
    p.pad(0, 'padfx2', 1, true)
    expect(p.builds.view(0).drops).toEqual([])
    expect(last('build', 0)).toBeUndefined()
  })
})

describe('the SHIFT pad modes', () => {
  test('BUILD holds a roll while the pad is held, then lets go', () => {
    p.pad(0, 'build', 1, true)
    expect(last('fx', 0).fx).toMatchObject({ kind: 'roll', beats: 0.25 })
    p.pad(0, 'build', 1, false)
    expect(last('fx', 0).fx.kind).toBeNull()
  })

  test('KEY SHIFT pads move the key, the lit pad or SHIFT puts it back', () => {
    p.pad(0, 'keyshift', 2, true)
    expect(last('keyShift', 0).semitones).toBe(3)
    p.pad(0, 'keyshift', 2, false)
    p.pad(0, 'keyshift', 2, true)
    expect(last('keyShift', 0).semitones).toBe(0)
    p.pad(0, 'keyshift', 5, true)
    expect(p.decks[0].keyShift).toBe(-2)
    p.pad(0, 'keyshift', 0, true, true)
    expect(p.decks[0].keyShift).toBe(0)
  })

  test('a new track puts the key back, key lock stays', () => {
    p.toggleKeyLock(0)
    p.setKeyShift(0, 2)
    p.trackLoaded(0, { bpm: 120, firstBeatSec: 0 }, none)
    expect(p.decks[0].keyShift).toBe(0)
    expect(p.decks[0].keyLock).toBe(true)
    expect(last('keyLock', 0).on).toBe(true)
  })

  test('SAMPLER pads play their slot on the next beat of a playing deck, SHIFT stops it', () => {
    p.pad(0, 'sampler', 3, true)
    expect(sent.at(-1)).toEqual({
      type: 'samplePlay',
      slot: 3,
      grid: { deck: 0, firstBeatSec: 0, beatSec: 0.5 }
    })
    p.pad(0, 'sampler', 3, true, true)
    expect(sent.at(-1)).toEqual({ type: 'sampleStop', slot: 3 })
  })

  test('a stopped deck plays samples at once', () => {
    p.onState(st({ playing: false }))
    p.pad(0, 'sampler', 0, true)
    expect(sent.at(-1)).toEqual({ type: 'samplePlay', slot: 0 })
  })

  test('an empty deck can play and stop a sample', () => {
    p.onState(st({ loaded: false, playing: false }))
    p.pad(0, 'sampler', 2, true)
    expect(sent.at(-1)).toEqual({ type: 'samplePlay', slot: 2 })
    p.pad(0, 'sampler', 2, false)
    p.pad(0, 'sampler', 2, true, true)
    expect(sent.at(-1)).toEqual({ type: 'sampleStop', slot: 2 })
  })
})

describe('typing a BPM', () => {
  test('plays at it, widening the range and moving the fader to match', () => {
    expect(p.setBpm(0, 132)).toBe(0)
    expect(last('setRate', 0).rate).toBeCloseTo(1.1, 9)
    expect(p.decks[0].range).toBe(0.1)
    expect(p.decks[0].fader01).toBeCloseTo(1, 9)
    p.setBpm(0, 102)
    expect(p.decks[0].range).toBe(0.16)
    expect(p.bpm(0)).toBeCloseTo(102, 9)
  })

  test('on a deck following the master, sets the master and the follower keeps up', () => {
    p.toggleSync(1)
    expect(p.setBpm(1, 125)).toBe(0)
    expect(p.bpm(0)).toBeCloseTo(125, 9)
    expect(last('setRate', 1).rate).toBeCloseTo(125 / 126, 9)
  })

  test('does nothing without a beat grid', () => {
    p.trackLoaded(0, null, none)
    expect(p.setBpm(0, 125)).toBeNull()
  })
})

describe('the on-screen SHIFT key', () => {
  test('stays on for the next pad, then lets go', () => {
    p.trackLoaded(0, { bpm: 120, firstBeatSec: 0 }, [{ sec: 4, color: null, name: '' }, ...none.slice(1)])
    p.toggleShiftLatch(0)
    expect(p.decks[0].shift).toBe(true)
    p.pad(0, 'hotcue', 0, true)
    expect(p.decks[0].hotCues[0]).toBeNull() // SHIFT and a hot cue pad clears it
    expect(p.decks[0].shift).toBe(false)
  })

  test('a second click turns it off, and SHIFT held on the controller still counts', () => {
    p.toggleShiftLatch(0)
    p.toggleShiftLatch(0)
    expect(p.decks[0].shift).toBe(false)
    p.setShift(0, true)
    p.setPadMode(0, 'build')
    expect(p.decks[0].shift).toBe(true)
  })
})

describe('memory cues', () => {
  test('MEMORY marks the beat while playing, and saves a playing loop', () => {
    const saved: number[] = []
    p.onMemoryCues = (_, cues) => saved.push(cues.length)
    p.onState(st({ positionSec: 10.1 }))
    expect(p.addMemoryCue(0)).toBe(0)
    expect(p.decks[0].memoryCues[0]).toEqual({ sec: 10, endSec: null, name: '' })
    expect(p.addMemoryCue(0)).toBe(-1) // already there
    p.onState(st({ looping: true, loopStartSec: 4, loopEndSec: 6 }))
    expect(p.addMemoryCue(0)).toBe(0) // sorted in before the first
    expect(p.decks[0].memoryCues[0]).toEqual({ sec: 4, endSec: 6, name: '' })
    expect(saved).toEqual([1, 2])
  })

  test('CALL goes to the one before or after; stopped it moves the cue point', () => {
    p.setMemoryCues(0, [
      { sec: 30, endSec: null, name: '' },
      { sec: 8, endSec: null, name: '' }
    ])
    p.onState(st({ playing: false, positionSec: 10 }))
    p.callMemoryCue(0, 1)
    expect(sent.at(-1)).toEqual({ type: 'setCue', deck: 0, seconds: 30 })
    p.callMemoryCue(0, -1)
    expect(sent.at(-1)).toEqual({ type: 'setCue', deck: 0, seconds: 8 })
  })

  test('playing, it jumps in time; a saved loop loops', () => {
    p.setMemoryCues(0, [{ sec: 16, endSec: 18, name: 'Break' }])
    p.goToMemoryCue(0, 0)
    expect(last('hotCue', 0)).toMatchObject({ seconds: 16, grid: { firstBeatSec: 0, beatSec: 0.5 } })
    expect(last('loop', 0)).toMatchObject({ startSec: 16, endSec: 18 })
  })

  test('name and delete', () => {
    p.setMemoryCues(0, [{ sec: 16, endSec: null, name: '' }])
    p.renameMemoryCue(0, 0, '  Drop ')
    expect(p.decks[0].memoryCues[0].name).toBe('Drop')
    p.removeMemoryCue(0, 0)
    expect(p.decks[0].memoryCues).toEqual([])
  })
})

describe('quantize', () => {
  test('off, cues and loops happen exactly where pressed, and jumps do not wait for the beat', () => {
    p.quantize = false
    p.onState(st({ positionSec: 10.13 }))
    p.pad(0, 'hotcue', 0, true)
    expect(p.decks[0].hotCues[0]?.sec).toBe(10.13)
    p.pad(0, 'hotcue', 0, false)
    p.pad(0, 'hotcue', 0, true)
    expect(last('hotCue', 0).grid).toBeUndefined()
    p.pad(0, 'sampler', 0, true)
    expect(sent.at(-1)).toEqual({ type: 'samplePlay', slot: 0 })
  })

  test('on, the same press lands on the beat', () => {
    p.onState(st({ positionSec: 10.13 }))
    p.pad(0, 'hotcue', 0, true)
    expect(p.decks[0].hotCues[0]?.sec).toBe(10)
  })
})
