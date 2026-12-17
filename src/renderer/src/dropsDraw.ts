// Drop flags and the armed build, drawn on both waveforms. Kept apart from Waveform.tsx, which
// only calls in from its draw loops.
import type { BuildView } from '../../controller/build'
import { cssVar } from './useFrame'

const colours = { build: '', ink: '', floor: '' }
/** The colours, read from tokens.css the first time they are needed. */
function colour(): typeof colours {
  if (colours.build === '') {
    colours.build = cssVar('--build')
    colours.ink = cssVar('--accent-ink')
    colours.floor = cssVar('--floor')
  }
  return colours
}

/** How strongly the armed build's target flag shows: it rises and falls once a second. */
const pulse = (now: number): number => 0.3 + 0.35 * (1 + Math.cos((now / 1000) * 2 * Math.PI))

/** Changes whenever the drops need drawing again, and every frame while a flag pulses. */
export const dropsKey = (view: BuildView, now: number): string =>
  `${JSON.stringify(view)}${view.armed === null ? '' : ` ${pulse(now).toFixed(2)}`}`

/** Shades the bars from where the armed build starts to its drop, more strongly once it plays. */
export function shadeBuild(
  g: CanvasRenderingContext2D,
  view: BuildView,
  x: (sec: number) => number,
  h: number
): void {
  if (view.armed === null) return
  const from = x(view.armed.startSec)
  g.fillStyle = colour().build
  g.globalAlpha = view.building ? 0.3 : 0.18
  g.fillRect(from, 0, x(view.armed.dropSec) - from, h)
  g.globalAlpha = 1
}

/**
 * A line at each drop with a flag on it: outlined for a drop the app found, solid for one the DJ
 * marked. The armed build's drop pulses. `labelled` draws a "DROP" flag along the bottom, as on the
 * scrolling waveform, with a thicker line so it is not taken for a red bar line; otherwise a small
 * pennant at the top, for the overview. Drawn after the beat and bar lines, so it sits on top.
 */
export function drawDropFlags(
  g: CanvasRenderingContext2D,
  view: BuildView,
  x: (sec: number) => number,
  w: number,
  h: number,
  labelled: boolean,
  now: number
): void {
  const c = colour()
  const dpr = window.devicePixelRatio || 1
  const flagW = (labelled ? 36 : 7) * dpr
  const flagH = (labelled ? 15 : 8) * dpr
  const top = labelled ? h - flagH : 0
  g.font = `800 ${10 * dpr}px 'Hanken Grotesk', sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (const drop of view.drops) {
    const at = x(drop.sec)
    if (at < -flagW || at > w) continue
    g.globalAlpha = drop.sec === view.armed?.dropSec ? pulse(now) : 1
    g.fillStyle = c.build
    g.fillRect(at, 0, Math.max(1, (labelled ? 3 : 1.5) * dpr), h)
    g.beginPath()
    if (labelled) g.rect(at, top, flagW, flagH)
    else {
      g.moveTo(at, top)
      g.lineTo(at + flagW, top + flagH / 2)
      g.lineTo(at, top + flagH)
      g.closePath()
    }
    if (drop.marked) g.fill()
    else {
      g.fillStyle = c.floor
      g.fill()
      g.strokeStyle = c.build
      // Drawn inside the flag only, so it is the same size as a solid one.
      g.save()
      g.clip()
      g.lineWidth = 3 * dpr
      g.stroke()
      g.restore()
    }
    if (labelled) {
      g.fillStyle = drop.marked ? c.ink : c.build
      g.fillText('DROP', at + flagW / 2, top + flagH / 2 + 0.5 * dpr)
    }
  }
  g.globalAlpha = 1
}
