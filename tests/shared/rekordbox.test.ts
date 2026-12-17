import { describe, expect, test } from 'vitest'
import { locationToPath, parseRekordboxXml } from '../../src/shared/rekordbox'

// Shaped like a real export from rekordbox 6 and 7.
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<DJ_PLAYLISTS Version="1.0.0">
  <PRODUCT Name="rekordbox" Version="7.0.4" Company="AlphaTheta"/>
  <COLLECTION Entries="3">
    <TRACK TrackID="11" Name="Babaloop (Extended)" Artist="AJ Christou" Album="" Genre="Tech House"
      Kind="MP3 File" TotalTime="460" Year="2023" AverageBpm="130.00" BitRate="320"
      Location="file://localhost/Users/tim/Desktop/music/Babaloop%20(Extended).mp3" Tonality="C">
      <TEMPO Inizio="1.234" Bpm="130.00" Metro="4/4" Battito="2"/>
      <POSITION_MARK Name="" Type="0" Start="30.5" Num="-1"/>
      <POSITION_MARK Name="Drop" Type="0" Start="64.1" Num="2" Red="40" Green="226" Blue="20"/>
      <POSITION_MARK Name="" Type="4" Start="80" End="82" Num="0" Red="255" Green="140" Blue="0"/>
      <POSITION_MARK Name="" Type="0" Start="12.25" Num="-1"/>
    </TRACK>
    <TRACK TrackID="12" Name="Caf&#233; &amp; &quot;Bar&quot;" Artist="Beltran, Harvy Valencia" Kind="FLAC File"
      TotalTime="387" Year="0" AverageBpm="0.00" Location="file://localhost/Users/tim/Desktop/music/Cafe%CC%81.flac" Tonality="8A"/>
    <TRACK TrackID="13" Name="Drift" Kind="WAV File" TotalTime="300" AverageBpm="124.00"
      Location="file://localhost/Users/tim/Desktop/music/drift.wav">
      <TEMPO Inizio="0.100" Bpm="124.00" Metro="4/4" Battito="1"/>
      <TEMPO Inizio="60.100" Bpm="125.50" Metro="4/4" Battito="1"/>
    </TRACK>
  </COLLECTION>
  <PLAYLISTS>
    <NODE Type="0" Name="ROOT" Count="2">
      <NODE Name="GROOVY TECH HOUSE" Type="1" KeyType="0" Entries="2">
        <TRACK Key="13"/>
        <TRACK Key="11"/>
      </NODE>
      <NODE Type="0" Name="Sets" Count="2">
        <NODE Name="Tim's 2026 Winter Mix" Type="1" KeyType="1" Entries="1">
          <TRACK Key="file://localhost/Users/tim/Desktop/music/drift.wav"/>
        </NODE>
        <NODE Name="Empty" Type="1" KeyType="0" Entries="0"/>
      </NODE>
    </NODE>
  </PLAYLISTS>
</DJ_PLAYLISTS>`

describe('rekordbox XML', () => {
  const lib = parseRekordboxXml(XML, false)

  test('reads tracks, tags and the beat grid', () => {
    expect(lib.tracks).toHaveLength(3)
    const [a, b, c] = lib.tracks
    expect(a).toMatchObject({
      path: '/Users/tim/Desktop/music/Babaloop (Extended).mp3',
      title: 'Babaloop (Extended)',
      artist: 'AJ Christou',
      genre: 'Tech House',
      year: 2023,
      key: 0,
      durationSec: 460,
      bpm: 130,
      format: 'MP3 320',
      tempoChanges: false
    })
    // 1.234 s is beat 3 of the track: the first beat is 1.234 - 2 * 60/130.
    expect(a.firstBeatSec).toBeCloseTo(1.234 - (2 * 60) / 130, 9)
    // Its first beat is beat 2 of a bar, so that bar started a beat earlier.
    expect(a.firstBarSec).toBeCloseTo(1.234 - 60 / 130, 9)
    expect(b).toMatchObject({
      title: 'Café & "Bar"',
      year: null,
      bpm: null,
      key: 21,
      format: 'FLAC'
    })
    expect(b.firstBeatSec).toBeNull()
    // macOS file names come decomposed; Backspin compares them composed.
    expect(b.path).toBe('/Users/tim/Desktop/music/Café.flac'.normalize('NFC'))
    expect(c.tempoChanges).toBe(true)
  })

  test('reads hot cues with colour and name, saved loops as cues, and memory cues in order', () => {
    const [a] = lib.tracks
    expect(a.hotCues[0]).toEqual({ sec: 80, color: '#ff8c00', name: '' })
    expect(a.hotCues[2]).toEqual({ sec: 64.1, color: '#28e214', name: 'Drop' })
    expect(a.hotCues.filter((c) => c !== null)).toHaveLength(2)
    expect(a.memoryCues).toEqual([12.25, 30.5])
  })

  test('reads playlists and folders, by track number or by file', () => {
    expect(lib.playlists.map((p) => p.name)).toEqual(['GROOVY TECH HOUSE', 'Sets'])
    const [groovy, sets] = lib.playlists
    expect(groovy.folder).toBe(false)
    expect(groovy.tracks).toEqual([
      '/Users/tim/Desktop/music/drift.wav',
      '/Users/tim/Desktop/music/Babaloop (Extended).mp3'
    ])
    expect(sets.folder).toBe(true)
    expect(sets.children.map((p) => [p.name, p.tracks.length])).toEqual([
      ["Tim's 2026 Winter Mix", 1],
      ['Empty', 0]
    ])
  })

  test('turns Windows locations into Windows paths', () => {
    expect(locationToPath('file://localhost/C:/Users/TIM/Music/A%20B.mp3', true)).toBe(
      'C:\\Users\\TIM\\Music\\A B.mp3'
    )
  })

  test('refuses anything that is not an export', () => {
    expect(() => parseRekordboxXml('<html></html>', false)).toThrow()
  })
})

describe('stars and colour tags', () => {
  test('reads stars as rekordbox writes them', async () => {
    const { rekordboxRating } = await import('../../src/shared/rekordbox')
    expect([0, 51, 102, 153, 204, 255].map((n) => rekordboxRating(String(n)))).toEqual([
      0, 1, 2, 3, 4, 5
    ])
    expect(rekordboxRating(undefined)).toBe(0)
  })
  test('reads a colour tag as the nearest of the eight', async () => {
    const { rekordboxColour } = await import('../../src/shared/rekordbox')
    expect(rekordboxColour('0xFF007F')).toBe(0)
    expect(rekordboxColour('0x25FDE9')).toBe(5)
    expect(rekordboxColour('0x660099')).toBe(7)
    expect(rekordboxColour('0xFE0101')).toBe(1)
    expect(rekordboxColour('')).toBeNull()
    expect(rekordboxColour('red')).toBeNull()
  })
})
