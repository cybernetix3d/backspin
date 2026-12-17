import { CHANNEL_KNOBS, SHARED_KNOBS, neutralMixer, type MixerPositions } from '../shared/mixer'
import type { ControlEvent } from './flx4'

export type MixerEvent = Extract<ControlEvent, { type: 'knob' | 'sharedKnob' | 'phones' | 'phonesMaster' }>

const is01 = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1

/** Positions saved by an earlier session; anything missing or odd falls back to the first-start position. */
function restore(saved: string | null): MixerPositions {
  const p = neutralMixer(0)
  if (saved === null) return p
  try {
    const s = JSON.parse(saved) as Partial<MixerPositions> | null
    for (const deck of [0, 1] as const) {
      for (const knob of CHANNEL_KNOBS) {
        const v = s?.channels?.[deck]?.[knob]
        if (is01(v)) p.channels[deck][knob] = v
      }
    }
    for (const knob of SHARED_KNOBS) {
      const v = s?.[knob]
      if (is01(v)) p[knob] = v
    }
  } catch {
    // Unreadable: start fresh.
  }
  return p
}

/**
 * What the hardware mixer is set to. The FLX4 does not report its positions, so
 * this starts from where they were last time and corrects each one as it moves.
 */
export class MixerState {
  onChange: (p: MixerPositions) => void = () => {}
  private readonly hardware: MixerPositions
  private readonly moved = new Set<string>()
  private seen = false
  private smartFader = false

  constructor(saved: string | null) {
    this.hardware = restore(saved)
  }

  /** Neutral until a controller has been seen: without one, tracks can still be previewed. */
  get positions(): MixerPositions {
    return { ...(this.seen ? this.hardware : neutralMixer(1)), smartFader: this.smartFader }
  }

  /** True once this control has moved since the app started, so its position is certain. */
  isSure(control: string): boolean {
    return !this.seen || this.moved.has(control)
  }

  /** An unplug mid-mix keeps the last positions, so a deck that was faded out stays out. */
  connected(): void {
    if (this.seen) return
    this.seen = true
    this.onChange(this.positions)
  }

  handle(ev: MixerEvent): void {
    this.seen = true
    this.press(ev)
  }

  /** Same as `handle`, for the on-screen buttons: they say nothing about whether a controller is there. */
  press(ev: MixerEvent): void {
    if (ev.type === 'knob') {
      this.hardware.channels[ev.deck][ev.knob] = ev.value
      this.moved.add(ev.knob + ev.deck)
    } else if (ev.type === 'sharedKnob') {
      this.hardware[ev.knob] = ev.value
      this.moved.add(ev.knob)
    } else if (!ev.down) {
      return
    } else if (ev.type === 'phonesMaster') {
      this.hardware.cueMaster = !this.hardware.cueMaster
    } else {
      this.hardware.cue[ev.deck] = !this.hardware.cue[ev.deck]
    }
    this.onChange(this.positions)
  }

  setSmartFader(on: boolean): void {
    this.smartFader = on
    this.onChange(this.positions)
  }

  save(): string {
    return JSON.stringify(this.hardware)
  }
}
