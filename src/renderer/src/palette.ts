// Colours that the code picks per item. The values live in styles/tokens.css.
import type { PadMode } from '../../controller/performance'

/** Each hot cue's colour, A to H, as a CSS variable name. */
export const hotCueVar = (index: number): string => `--hc-${'abcdefgh'[index]}`

/** The colour that stands for each pad mode, on its button and its pads. */
export const MODE_VAR: Record<PadMode, string> = {
  hotcue: '--accent',
  padfx: '--fx',
  beatjump: '--jump',
  beatloop: '--loop',
  build: '--fx',
  sampler: '--sampler',
  padfx2: '--build',
  keyshift: '--keyshift'
}

/** A style that sets the colour an element draws with (`--c` in app.css). */
export const tint = (cssVar: string): React.CSSProperties =>
  ({ '--c': `var(${cssVar})` }) as React.CSSProperties

/**
 * A key's colour: each hour of the key wheel has its own hue, going round the colour wheel as the
 * key wheel goes round, so keys that mix look alike (as in Mixed In Key). Sets `--h` for the
 * .camelot rules in hardware.css.
 */
export const keyHue = (hour: number): number => (165 - (hour - 1) * 30 + 360) % 360

export const keyTint = (hour: number): React.CSSProperties =>
  ({ '--h': keyHue(hour) }) as React.CSSProperties
