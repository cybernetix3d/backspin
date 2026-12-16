const FLOOR_DB = 36
const FALL_PER_SEC = 1.6

/** A level meter's next reading, 0 to 1: jumps up with the sound, falls back smoothly. */
export function meterStep(was: number, peak: number, seconds: number): number {
  const now = peak <= 0 ? 0 : Math.min(1, Math.max(0, 1 + (20 * Math.log10(peak)) / FLOOR_DB))
  return Math.max(now, was - FALL_PER_SEC * seconds, 0)
}
