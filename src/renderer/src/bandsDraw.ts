import type { Bands } from '../../audio/bands'
import { cssVar } from './useFrame'

const LAYERS = [
  ['low', '--wave-low'],
  ['mid', '--wave-mid'],
  ['high', '--wave-high']
] as const

/**
 * Draws a three-colour waveform: bass at the back, mids over it, highs in front.
 * `x` says where each point goes across the canvas.
 */
export function drawBands(
  g: CanvasRenderingContext2D,
  bands: Pick<Bands, 'low' | 'mid' | 'high'>,
  first: number,
  last: number,
  x: (point: number) => number
): void {
  if (last < first) return
  const mid = g.canvas.height / 2
  for (const [band, colour] of LAYERS) {
    const size = bands[band]
    g.fillStyle = colourOf(colour)
    g.beginPath()
    g.moveTo(x(first), mid)
    for (let i = first; i <= last; i++) g.lineTo(x(i), mid - size[i] * mid * 0.96)
    g.lineTo(x(last + 1), mid)
    for (let i = last; i >= first; i--) g.lineTo(x(i), mid + size[i] * mid * 0.96)
    g.fill()
  }
}

const colours = new Map<string, string>()
function colourOf(name: string): string {
  let c = colours.get(name)
  if (c === undefined) colours.set(name, (c = cssVar(name)))
  return c
}
