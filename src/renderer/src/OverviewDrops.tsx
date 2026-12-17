// The overview's drops and armed build, on a canvas of their own above its waveform.
import { useRef } from 'react'
import type { DeckId } from '../../shared/types'
import { drawDropFlags, dropsKey, shadeBuild } from './dropsDraw'
import type { DeckTrack, Session } from './session'
import { fitCanvas, useFrame } from './useFrame'

export function OverviewDrops({
  session,
  deck,
  track
}: {
  session: Session
  deck: DeckId
  track: DeckTrack | null
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawn = useRef('')
  useFrame((now) => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const view = session.perf.builds.view(deck)
    const key = `${track?.path} ${dropsKey(view, now)}`
    if (!fitCanvas(canvas) && key === drawn.current) return
    drawn.current = key
    const g = canvas.getContext('2d')
    if (g === null) return
    const { width: w, height: h } = canvas
    g.clearRect(0, 0, w, h)
    if (track === null || track.durationSec <= 0) return
    const x = (sec: number): number => (sec / track.durationSec) * w
    shadeBuild(g, view, x, h)
    drawDropFlags(g, view, x, w, h, false, now)
  })
  return <canvas className="strip-drops" ref={canvasRef} aria-hidden="true" />
}
