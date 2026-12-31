import { CHANNEL_KNOBS, SHARED_KNOBS, neutralMixer, type MixerPositions } from '../shared/mixer'
import type { DeckId } from '../shared/types'
import type { ControlEvent } from './flx4'

export type MixerEvent = Extract<
  ControlEvent,
  { type: 'knob' | 'sharedKnob' | 'phones' | 'phonesMaster' }
>

/** A held fader has to be moved this far by hand to take over, so a worn one cannot do it alone. */
const TAKE_OVER = 0.03
/** Below this a channel fader counts as down. */
export const FADER_DOWN = 0.05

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
  /** Controls auto mix has moved, and where the real one was then. They stay until it is moved. */
  private readonly held = new Map<string, { value: number; hardware: number }>()
  private bassSwap = false

  constructor(saved: string | null) {
    this.hardware = restore(saved)
  }

  /** Neutral until a controller has been seen: without one, tracks can still be previewed. */
  get positions(): MixerPositions {
    const p = this.seen ? this.hardware : neutralMixer(1)
    const [a, b] = p.channels
    return {
      ...p,
      channels: [
        { ...a, fader: this.held.get('fader0')?.value ?? a.fader },
        { ...b, fader: this.held.get('fader1')?.value ?? b.fader }
      ],
      crossfader: this.held.get('crossfader')?.value ?? p.crossfader,
      smartFader: this.smartFader || this.bassSwap
    }
  }

  // ---- auto mix ----

  /** Moves the crossfader for auto mix, and holds it there until it is moved by hand. */
  holdCrossfader(value: number): void {
    const hardware = this.held.get('crossfader')?.hardware ?? this.hardware.crossfader
    this.held.set('crossfader', { value, hardware })
    this.onChange(this.positions)
  }

  get holdsCrossfader(): boolean {
    return this.held.has('crossfader')
  }

  /** Makes sure a deck coming in can be heard: a channel fader that is down is held up. */
  openChannel(deck: DeckId): void {
    const { fader } = this.positions.channels[deck]
    // With no controller seen the faders are open. Keep them so when a control is first moved.
    if (this.seen && fader > FADER_DOWN) return
    this.held.set('fader' + deck, {
      value: this.seen ? 1 : fader,
      hardware: this.hardware.channels[deck].fader
    })
    this.onChange(this.positions)
  }

  /** Only one deck has bass at a time, as with Smart Fader. */
  swapBass(on: boolean): void {
    if (this.bassSwap === on) return
    this.bassSwap = on
    this.onChange(this.positions)
  }

  private letGo(control: string, value: number): void {
    const held = this.held.get(control)
    if (held !== undefined && Math.abs(value - held.hardware) > TAKE_OVER) this.held.delete(control)
  }

  /** True once this control has moved since the app started, so its position is certain. */
  isSure(control: string): boolean {
    return !this.seen || (this.moved.has(control) && !this.held.has(control))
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
      this.letGo(ev.knob + ev.deck, ev.value)
    } else if (ev.type === 'sharedKnob') {
      this.hardware[ev.knob] = ev.value
      this.moved.add(ev.knob)
      this.letGo(ev.knob, ev.value)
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
