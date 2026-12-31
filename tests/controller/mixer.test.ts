import { describe, expect, test } from 'vitest'
import { MixerState } from '../../src/controller/mixer'
import { neutralMixer } from '../../src/shared/mixer'

describe('MixerState', () => {
  test('with no controller everything is open, so a track can be previewed', () => {
    expect(new MixerState(null).positions).toEqual(neutralMixer(1))
  })

  test('a first start with a controller has the faders down', () => {
    const m = new MixerState(null)
    m.connected()
    expect(m.positions).toEqual(neutralMixer(0))
    expect(m.isSure('fader0')).toBe(false)
  })

  test('remembers positions between sessions, but not which decks were cued', () => {
    const m = new MixerState(null)
    m.handle({ type: 'knob', deck: 1, knob: 'fader', value: 0.8 })
    m.handle({ type: 'sharedKnob', knob: 'crossfader', value: 0.2 })
    m.handle({ type: 'phones', deck: 0, down: true })
    expect(m.isSure('fader1')).toBe(true)
    const next = new MixerState(m.save())
    next.connected()
    expect(next.positions.channels[1].fader).toBe(0.8)
    expect(next.positions.crossfader).toBe(0.2)
    expect(next.positions.cue).toEqual([false, false])
  })

  test('headphone buttons toggle on press only', () => {
    const m = new MixerState(null)
    const press = (): void => {
      m.handle({ type: 'phones', deck: 0, down: true })
      m.handle({ type: 'phones', deck: 0, down: false })
    }
    press()
    expect(m.positions.cue).toEqual([true, false])
    press()
    expect(m.positions.cue).toEqual([false, false])
  })

  test('damaged saved positions fall back safely', () => {
    for (const bad of ['', '{', 'null', '[]', '{"channels":[{"fader":9}],"crossfader":"x"}']) {
      const m = new MixerState(bad)
      m.connected()
      expect(m.positions).toEqual(neutralMixer(0))
    }
  })
})

describe('moved on screen with no controller', () => {
  test('one control moves and the rest stay as they were', () => {
    const saved = new MixerState(null)
    saved.handle({ type: 'knob', deck: 0, knob: 'low', value: 0.1 })
    saved.handle({ type: 'sharedKnob', knob: 'crossfader', value: 0.9 })
    for (const memory of [null, saved.save()]) {
      const m = new MixerState(memory)
      m.press({ type: 'knob', deck: 1, knob: 'filter', value: 0.7 })
      const wanted = neutralMixer(1)
      wanted.channels[1].filter = 0.7
      expect(m.positions).toEqual(wanted)
      expect(m.isSure('fader0')).toBe(true)
    }
  })

  test('it does not change where the FLX4 is remembered to be', () => {
    const m = new MixerState(null)
    m.handle({ type: 'knob', deck: 0, knob: 'fader', value: 0.6 })
    const later = new MixerState(m.save())
    later.press({ type: 'knob', deck: 0, knob: 'fader', value: 0.2 })
    expect(later.save()).toBe(m.save())
  })

  test('plugging in afterwards does not make the sound jump, but nothing is certain yet', () => {
    const m = new MixerState(null)
    m.press({ type: 'knob', deck: 0, knob: 'fader', value: 0.8 })
    const before = m.positions
    m.connected()
    expect(m.positions).toEqual(before)
    expect(m.isSure('fader0')).toBe(false)
    m.handle({ type: 'knob', deck: 0, knob: 'fader', value: 0.5 })
    expect(m.positions.channels[0].fader).toBe(0.5)
    expect(m.isSure('fader0')).toBe(true)
  })

  test('the headphone buttons work', () => {
    const m = new MixerState(null)
    m.press({ type: 'phones', deck: 1, down: true })
    expect(m.positions.cue).toEqual([false, true])
  })
})

describe('positions held for auto mix', () => {
  test('decks auto mix opened stay open when an FLX4 is plugged in', () => {
    const m = new MixerState(null)
    m.openChannel(0)
    m.connected()
    expect(m.positions.channels[0].fader).toBe(1)
  })

  test('any move on screen takes over', () => {
    const m = new MixerState(null)
    m.holdCrossfader(0.5)
    m.press({ type: 'sharedKnob', knob: 'crossfader', value: 0.51 })
    expect(m.holdsCrossfader).toBe(false)
    expect(m.positions.crossfader).toBe(0.51)
  })

  test('the crossfader stays where auto mix put it until the real one is moved', () => {
    const m = new MixerState(null)
    m.handle({ type: 'sharedKnob', knob: 'crossfader', value: 0.5 })
    m.holdCrossfader(1)
    expect(m.positions.crossfader).toBe(1)
    expect(m.isSure('crossfader')).toBe(false)
    m.handle({ type: 'sharedKnob', knob: 'crossfader', value: 0.52 })
    expect(m.positions.crossfader).toBe(1)
    m.handle({ type: 'sharedKnob', knob: 'crossfader', value: 0.6 })
    expect(m.positions.crossfader).toBe(0.6)
    expect(m.holdsCrossfader).toBe(false)
    expect(m.isSure('crossfader')).toBe(true)
  })

  test('held positions are not saved as where the hardware is', () => {
    const m = new MixerState(null)
    m.connected()
    m.holdCrossfader(1)
    m.openChannel(0)
    expect(m.positions.channels[0].fader).toBe(1)
    const next = new MixerState(m.save())
    next.connected()
    expect(next.positions).toEqual(neutralMixer(0))
  })

  test('a channel that is already up is left alone', () => {
    const m = new MixerState(null)
    m.handle({ type: 'knob', deck: 1, knob: 'fader', value: 0.4 })
    m.openChannel(1)
    expect(m.positions.channels[1].fader).toBe(0.4)
  })
})
