import { describe, expect, test } from 'vitest'
import { neutralMixer } from '../../src/shared/mixer'
import { onMaster, PlayedCounter, type DeckHearing } from '../../src/renderer/src/played'

const FPS = 60
const TRACK = 200

/** Plays deck A from `from` for `seconds`, reporting 60 times a second like the engine. */
function play(
  counter: PlayedCounter,
  from: number,
  seconds: number,
  over: Partial<DeckHearing> = {}
): number {
  let at = from
  for (let i = 0; i < seconds * FPS; i++) {
    at += 1 / FPS
    counter.update([
      {
        path: '/m/a.mp3',
        playing: true,
        scratching: false,
        positionSec: at,
        durationSec: TRACK,
        onMaster: true,
        ...over
      },
      {
        path: null,
        playing: false,
        scratching: false,
        positionSec: 0,
        durationSec: 0,
        onMaster: true
      }
    ])
  }
  return at
}

function counter(): { counter: PlayedCounter; played: string[] } {
  const played: string[] = []
  return { counter: new PlayedCounter((p) => played.push(p)), played }
}

describe('played tracks', () => {
  test('counts once half the track has been heard through the master', () => {
    const { counter: c, played } = counter()
    const at = play(c, 0, TRACK * 0.45)
    expect(played).toEqual([])
    play(c, at, TRACK * 0.06)
    expect(played).toEqual(['/m/a.mp3'])
    // Only once per load.
    play(c, TRACK * 0.6, 30)
    expect(played).toEqual(['/m/a.mp3'])
  })

  test('in the headphones only, it does not count', () => {
    const { counter: c, played } = counter()
    play(c, 0, TRACK, { onMaster: false })
    expect(played).toEqual([])
  })

  test('skipping through to check a track does not count', () => {
    const { counter: c, played } = counter()
    // Five seconds at a time, at ten places through the track.
    for (let spot = 0; spot < 10; spot++) play(c, spot * 20, 5)
    expect(played).toEqual([])
  })

  test('a loop played over and over counts its seconds once', () => {
    const { counter: c, played } = counter()
    for (let i = 0; i < 40; i++) play(c, 60, 8)
    expect(played).toEqual([])
  })

  test('paused or scratching does not count', () => {
    const { counter: c, played } = counter()
    play(c, 0, TRACK, { playing: false })
    play(c, 0, TRACK, { scratching: true })
    expect(played).toEqual([])
  })

  test('the master hears a deck when its fader is up and the crossfader lets it through', () => {
    const mixer = neutralMixer(1)
    expect(onMaster(mixer, 0)).toBe(true)
    mixer.channels[0].fader = 0.02
    expect(onMaster(mixer, 0)).toBe(false)
    mixer.channels[0].fader = 1
    mixer.crossfader = 1
    expect(onMaster(mixer, 0)).toBe(false)
    expect(onMaster(mixer, 1)).toBe(true)
  })
})
