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
  private hardware: MixerPositions
  /** Set on screen while no controller has been seen, so the FLX4's own positions are not lost. */
  private screen: MixerPositions | null = null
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
    const p = this.unheld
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

  /** The positions without the ones auto mix holds. */
  private get unheld(): MixerPositions {
    return this.seen ? this.hardware : (this.screen ?? neutralMixer(1))
  }

  // ---- auto mix ----

  /** Moves the crossfader for auto mix, and holds it there until it is moved by hand. */
  holdCrossfader(value: number): void {
    const hardware = this.held.get('crossfader')?.hardware ?? this.unheld.crossfader
    this.held.set('crossfader', { value, hardware })
    this.onChange(this.positions)
  }

  get holdsCrossfader(): boolean {
    return this.held.has('crossfader')
  }

  /** Makes sure a deck coming in can be heard: a channel fader that is down is held up. */
  openChannel(deck: DeckId): void {
    const { fader } = this.positions.channels[deck]
    const up = fader > FADER_DOWN
    // With no controller seen, hold it even so: plugging one in must not cut the mix.
    if (this.seen && up) return
    this.held.set('fader' + deck, {
      value: up ? fader : 1,
      hardware: this.unheld.channels[deck].fader
    })
    this.onChange(this.positions)
  }

  /** Only one deck has bass at a time, as with Smart Fader. */
  swapBass(on: boolean): void {
    if (this.bassSwap === on) return
    this.bassSwap = on
    this.onChange(this.positions)
  }

  private touched(control: string, value: number): void {
    if (this.seen) this.moved.add(control)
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
    this.see()
    this.onChange(this.positions)
  }

  /** What was set on screen carries on, so plugging in mid-mix does not make the sound jump. */
  private see(): void {
    if (this.seen) return
    this.seen = true
    if (this.screen !== null) this.hardware = this.screen
    const { crossfader, channels } = this.hardware
    for (const [control, held] of this.held)
      held.hardware =
        control === 'crossfader' ? crossfader : channels[control === 'fader0' ? 0 : 1].fader
  }

  /** A control on the controller. */
  handle(ev: MixerEvent): void {
    this.see()
    this.apply(ev, this.hardware)
  }

  /** The same control on screen, which says nothing about whether a controller is there. */
  press(ev: MixerEvent): void {
    // A mouse does not jitter as a worn fader can, so any move takes over from auto mix.
    if (ev.type === 'knob') this.held.delete(ev.knob + ev.deck)
    else if (ev.type === 'sharedKnob') this.held.delete(ev.knob)
    this.apply(ev, this.seen ? this.hardware : (this.screen ??= neutralMixer(1)))
  }

  private apply(ev: MixerEvent, to: MixerPositions): void {
    if (ev.type === 'knob') {
      to.channels[ev.deck][ev.knob] = ev.value
      this.touched(ev.knob + ev.deck, ev.value)
    } else if (ev.type === 'sharedKnob') {
      to[ev.knob] = ev.value
      this.touched(ev.knob, ev.value)
    } else if (!ev.down) {
      return
    } else if (ev.type === 'phonesMaster') {
      to.cueMaster = !to.cueMaster
    } else {
      to.cue[ev.deck] = !to.cue[ev.deck]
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
