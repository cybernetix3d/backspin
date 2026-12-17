// The browse box: shown while the browse knob turns, so the chosen track is always in view
// without the library taking over the screen (2026-12-17, Tim).

/** How long the box stays after the knob stops. */
const HOLD_MS = 1500

export class Browse {
  shown = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private readonly listeners = new Set<() => void>()

  /** Shows the box, or keeps it up a while longer. */
  poke(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      this.set(false)
    }, HOLD_MS)
    this.set(true)
  }

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
  getShown = (): boolean => this.shown

  private set(shown: boolean): void {
    if (shown === this.shown) return
    this.shown = shown
    for (const cb of this.listeners) cb()
  }
}
