import { useEffect, useLayoutEffect, useRef } from 'react'

/** Calls `draw` once per display frame without causing React renders. */
export function useFrame(draw: (now: number) => void): void {
  const ref = useRef(draw)
  useLayoutEffect(() => {
    ref.current = draw
  }, [draw])
  useEffect(() => {
    let id = 0
    const loop = (now: number): void => {
      ref.current(now)
      id = requestAnimationFrame(loop)
    }
    id = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(id)
  }, [])
}

/** Sizes a canvas to its box in device pixels. Returns true if it changed. */
export function fitCanvas(canvas: HTMLCanvasElement): boolean {
  const dpr = window.devicePixelRatio || 1
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr))
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr))
  if (canvas.width === w && canvas.height === h) return false
  canvas.width = w
  canvas.height = h
  return true
}

export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

/** Where the deck is right now, smoothed between engine updates. */
export function livePosition(
  s: {
    playing: boolean
    scratching: boolean
    positionSec: number
    durationSec: number
    rate: number
  },
  stateAt: number,
  now: number
): number {
  if (!s.playing || s.scratching) return s.positionSec
  const ahead = Math.min(0.05, Math.max(0, (now - stateAt) / 1000))
  return Math.min(s.durationSec, s.positionSec + ahead * s.rate)
}

export function formatTime(seconds: number): string {
  const t = Math.max(0, Math.round(seconds * 10) / 10)
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`
}
