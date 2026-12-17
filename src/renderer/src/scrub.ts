// Dragging the big waveforms with the mouse, a backup for the jog wheel top.
// It sends the same scratch commands as the jog, so it sounds the same.
import { useMemo } from 'react'
import type { HTMLAttributes } from 'react'
import type { DeckId, EngineCommand, EngineState } from '../../shared/types'

/** The part of the engine a scrub needs. */
interface ScrubEngine {
  send(cmd: EngineCommand): void
  readonly state: EngineState
}

/** Seconds of playing time shown across the scrolling waveform at normal speed. */
export const ZOOM_SECONDS = 8
/** How far the pointer moves before a press becomes a scratch, so a click leaves the track alone. */
export const SCRUB_START_PX = 3

/**
 * Seconds across the waveform's width. It always shows the same playing time, so a
 * faster track is squeezed and a slower one stretched.
 */
export const zoomSpan = (rate: number): number => ZOOM_SECONDS * Math.min(4, Math.max(0.25, rate))

/**
 * Seconds of audio for a pointer move of `pixels` across a waveform `width` pixels wide.
 * Dragging right pulls the track back, as if grabbing the record.
 */
export function scrubSeconds(pixels: number, width: number, rate: number): number {
  if (width <= 0 || pixels === 0) return 0
  return (-pixels / width) * zoomSpan(rate)
}

/** One deck's mouse scratch: press, drag, let go. */
export class Scrub {
  private from: number | null = null
  private last = 0
  private scratching = false

  constructor(
    private readonly deck: DeckId,
    private readonly send: (cmd: EngineCommand) => void
  ) {}

  down(x: number): void {
    this.from = x
    this.last = x
    this.scratching = false
  }

  move(x: number, width: number, rate: number): void {
    if (this.from === null) return
    if (!this.scratching) {
      if (Math.abs(x - this.from) < SCRUB_START_PX) return
      this.scratching = true
      this.send({ type: 'scratchStart', deck: this.deck })
    }
    const seconds = scrubSeconds(x - this.last, width, rate)
    this.last = x
    if (seconds !== 0) this.send({ type: 'scratchMove', deck: this.deck, seconds })
  }

  up(): void {
    if (this.scratching) this.send({ type: 'scratchEnd', deck: this.deck })
    this.from = null
    this.scratching = false
  }
}

/** Pointer handlers for a zoomed waveform. */
export function useScrub(engine: ScrubEngine, deck: DeckId): HTMLAttributes<HTMLDivElement> {
  return useMemo(() => {
    const scrub = new Scrub(deck, (cmd) => engine.send(cmd))
    const end = (): void => scrub.up()
    return {
      onPointerDown(ev) {
        if (ev.button !== 0 || !engine.state[deck].loaded) return
        ev.preventDefault()
        ev.currentTarget.setPointerCapture(ev.pointerId)
        scrub.down(ev.clientX)
      },
      onPointerMove(ev) {
        if (!ev.currentTarget.hasPointerCapture(ev.pointerId)) return
        scrub.move(ev.clientX, ev.currentTarget.clientWidth, engine.state[deck].rate)
      },
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end
    }
  }, [engine, deck])
}
