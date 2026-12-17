// Musical keys. A key is a number from 0 to 23: the root note (0 = C, 1 = C#...),
// plus 12 for minor.

const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const ROOTS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** The short musical name, such as "Am" or "F#". */
export function keyName(key: number): string {
  return NAMES[key % 12] + (key >= 12 ? 'm' : '')
}

/** Place on the DJ's key wheel: 1 to 12, then A for minor or B for major. */
function wheel(key: number): { hour: number; minor: boolean } {
  const minor = key >= 12
  const major = minor ? key - 12 + 3 : key
  return { hour: ((major * 7 + 7) % 12) + 1, minor }
}

/** The key wheel name, such as "8A" for A minor. */
export function wheelName(key: number): string {
  const { hour, minor } = wheel(key)
  return `${hour}${minor ? 'A' : 'B'}`
}

/** The hour on the key wheel, 1 to 12. Keys that mix share or neighbour an hour. */
export function wheelHour(key: number): number {
  return wheel(key).hour
}

/** Sorts keys round the wheel, so neighbours in a list mix well. */
export function wheelOrder(key: number): number {
  const { hour, minor } = wheel(key)
  return hour * 2 + (minor ? 0 : 1)
}

/** True for the same key, one step round the wheel, or the relative major or minor. */
export function keysMatch(a: number, b: number): boolean {
  const x = wheel(a)
  const y = wheel(b)
  const apart = (x.hour - y.hour + 12) % 12
  return x.minor === y.minor ? apart === 0 || apart === 1 || apart === 11 : apart === 0
}

/** The key a track sounds in at another speed: faster is higher, as on a record. */
export function keyAtRate(key: number, rate: number): number {
  const semitones = Math.round(12 * Math.log2(Math.max(0.01, rate)))
  return (((((key % 12) + semitones) % 12) + 12) % 12) + (key >= 12 ? 12 : 0)
}

/** Reads a key from a file's tags: "Am", "A minor", "8A" and "1m" all mean A minor. */
export function parseKey(text: string): number | null {
  const t = text.trim().replace(/♯/g, '#').replace(/♭/g, 'b')
  const onWheel = /^(1[0-2]|0?[1-9])\s*([ABdm])$/i.exec(t)
  if (onWheel !== null) {
    const letter = onWheel[2].toLowerCase()
    const open = letter === 'd' || letter === 'm'
    const hour = open ? ((Number(onWheel[1]) + 6) % 12) + 1 : Number(onWheel[1])
    const minor = letter === 'a' || letter === 'm'
    for (let key = minor ? 12 : 0; key < (minor ? 24 : 12); key++)
      if (wheel(key).hour === hour) return key
  }
  const named = /^([A-G])([#b]?)\s*(m|min|minor|maj|major)?$/i.exec(t)
  if (named === null) return null
  const root = ROOTS[named[1].toUpperCase()] + (named[2] === '#' ? 1 : named[2] === '' ? 0 : -1)
  const minor = /^m(in|inor)?$/.test((named[3] ?? '').toLowerCase())
  return ((root + 12) % 12) + (minor ? 12 : 0)
}
