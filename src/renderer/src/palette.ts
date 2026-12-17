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
  build: '--build'
}

/** A style that sets the colour an element draws with (`--c` in app.css). */
export const tint = (cssVar: string): React.CSSProperties =>
  ({ '--c': `var(${cssVar})` }) as React.CSSProperties
