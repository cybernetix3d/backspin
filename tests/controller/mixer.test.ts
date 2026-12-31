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

describe('positions held for auto mix', () => {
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
