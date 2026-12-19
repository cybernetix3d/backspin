import { describe, expect, test } from 'vitest'
import type { LibraryTrack } from '../../src/shared/library'
import {
  bpmRange,
  filtersOn,
  NO_FILTER,
  trackPasses,
  type Reference
} from '../../src/renderer/src/trackFilter'

const track = (over: Partial<LibraryTrack>): LibraryTrack => ({
  path: 'x',
  title: 'x',
  artist: '',
  album: '',
  genre: '',
  groups: [],
  year: null,
  format: '',
  key: null,
  hasArt: false,
  durationSec: null,
  bpm: null,
  addedAt: 0,
  version: '',
  status: 'ready',
  preview: null,
  locked: false,
  playedAt: null,
  rating: 0,
  colour: null,
  ...over
})
// A minor is 8A on the key wheel.
const ref: Reference = { deck: 0, key: 21, bpm: 125 }

describe('track filters', () => {
  test('no filters let everything through', () => {
    expect(trackPasses(NO_FILTER, ref)(track({}))).toBe(true)
    expect(filtersOn(NO_FILTER)).toBe(0)
  })

  test('key match takes the same key, its neighbours and the relative major', () => {
    const pass = trackPasses({ ...NO_FILTER, keyMatch: true }, ref)
    expect(pass(track({ key: 21 }))).toBe(true) // 8A
    expect(pass(track({ key: 16 }))).toBe(true) // E minor, 9A
    expect(pass(track({ key: 14 }))).toBe(true) // D minor, 7A
    expect(pass(track({ key: 0 }))).toBe(true) // C major, 8B
    expect(pass(track({ key: 18 }))).toBe(false) // F# minor, 11A
    expect(pass(track({ key: null }))).toBe(false)
  })

  test('with no deck key to match, key match shows everything', () => {
    const pass = trackPasses({ ...NO_FILTER, keyMatch: true }, null)
    expect(pass(track({ key: 18 }))).toBe(true)
  })

  test('near the deck follows its tempo', () => {
    const f = { ...NO_FILTER, nearPct: 6 }
    expect(bpmRange(f, ref)).toEqual({ min: 117.5, max: 132.5 })
    const pass = trackPasses(f, ref)
    expect(pass(track({ bpm: 130 }))).toBe(true)
    expect(pass(track({ bpm: 140 }))).toBe(false)
    expect(pass(track({ bpm: null }))).toBe(false)
  })

  test('a typed range, open at either end or typed backwards', () => {
    expect(bpmRange({ ...NO_FILTER, bpmMin: 120 }, null)).toEqual({ min: 120, max: Infinity })
    expect(bpmRange({ ...NO_FILTER, bpmMin: 130, bpmMax: 120 }, null)).toEqual({
      min: 120,
      max: 130
    })
    const pass = trackPasses({ ...NO_FILTER, bpmMin: 120, bpmMax: 128 }, null)
    expect([118, 120, 128, 129].map((bpm) => pass(track({ bpm })))).toEqual([
      false,
      true,
      true,
      false
    ])
  })

  test('stars and colour tags', () => {
    const pass = trackPasses({ ...NO_FILTER, minRating: 3, colours: [1, 4] }, null)
    expect(pass(track({ rating: 4, colour: 4 }))).toBe(true)
    expect(pass(track({ rating: 2, colour: 4 }))).toBe(false)
    expect(pass(track({ rating: 5, colour: 0 }))).toBe(false)
    expect(pass(track({ rating: 5, colour: null }))).toBe(false)
    expect(filtersOn({ ...NO_FILTER, minRating: 3, colours: [1], keyMatch: true, bpmMin: 1 })).toBe(
      4
    )
  })

  test('genres and groups each allow multiple choices and combine with existing filters', () => {
    const filter = {
      ...NO_FILTER,
      genres: ['House', 'UK Garage'],
      groups: ['Warmup', 'After'],
      nearPct: 3,
      minRating: 3
    }
    const pass = trackPasses(filter, ref)
    const base = track({ genre: 'Dance, HOUSE', groups: ['Peak', 'warmup'], bpm: 125, rating: 4 })
    expect(pass(base)).toBe(true)
    expect(pass({ ...base, genre: 'UK garage', groups: ['After'] })).toBe(true)
    expect(pass({ ...base, genre: 'Deep House' })).toBe(false)
    expect(pass({ ...base, groups: ['Peak'] })).toBe(false)
    expect(pass({ ...base, bpm: 90 })).toBe(false)
    expect(pass({ ...base, rating: 2 })).toBe(false)
    expect(filtersOn(filter)).toBe(4)
  })

  test('tracks with no genre or no group can be found for tagging', () => {
    const pass = trackPasses({ ...NO_FILTER, genres: [''], groups: ['', 'Peak'] }, null)
    expect(pass(track({}))).toBe(true)
    expect(pass(track({ groups: ['Peak'] }))).toBe(true)
    expect(pass(track({ groups: ['After'] }))).toBe(false)
    expect(pass(track({ genre: 'House' }))).toBe(false)
  })
})
