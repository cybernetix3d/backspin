import { useRef } from 'react'
import { faderGain } from '../../audio/core/curves'
import type { ChannelKnob } from '../../shared/mixer'
import { meterStep } from '../../shared/meter'
import type { DeckId } from '../../shared/types'
import type { Session } from './session'
import { useFrame } from './useFrame'

const KNOBS: [ChannelKnob, string][] = [
  ['trim', 'Trim'],
  ['high', 'High'],
  ['mid', 'Mid'],
  ['low', 'Low'],
  ['filter', 'Filter']
]
const DECKS: DeckId[] = [0, 1]
const percent = (v: number): string => `${(v * 100).toFixed(1)}%`

/** Shows what the hardware mixer is doing. Nothing here can be clicked. */
export function Mixer({ session }: { session: Session }): React.JSX.Element {
  const root = useRef<HTMLElement>(null)
  const meter = useRef([0, 0])
  const last = useRef({ at: 0, shown: new Map<string, string>() })

  // Knobs and levels change every frame, so they are written straight to the page.
  useFrame((now) => {
    if (root.current === null) return
    const page = root.current
    const { shown } = last.current
    const elapsed = Math.min(0.2, (now - last.current.at) / 1000)
    last.current.at = now
    const put = (name: string, value: string, write: (el: HTMLElement) => void): void => {
      if (shown.get(name) === value) return
      const el = page.querySelector<HTMLElement>(`[data-part="${name}"]`)
      if (el === null) return
      shown.set(name, value)
      write(el)
    }
    const control = (name: string, value: number, off: boolean): void => {
      const sure = session.mixer.isSure(name)
      put(name, `${percent(value)} ${off} ${sure}`, (el) => {
        el.style.setProperty('--v', percent(value))
        el.classList.toggle('killed', off)
        el.classList.toggle('unsure', !sure)
      })
    }

    const p = session.mixer.positions
    for (const deck of DECKS) {
      for (const [knob] of KNOBS) {
        const v = p.channels[deck][knob]
        control(knob + deck, v, knob !== 'filter' && v < 0.01)
      }
      const fader = p.channels[deck].fader
      control(`fader${deck}`, fader, faderGain(fader) === 0)
      const level = meterStep(meter.current[deck], session.engine.state[deck].level, elapsed)
      meter.current[deck] = level
      put(`level${deck}`, percent(level), (el) => el.style.setProperty('--level', percent(level)))
      put(`cue${deck}`, String(p.cue[deck]), (el) => {
        el.textContent = p.cue[deck] ? 'Cue on' : 'Cue off'
        el.classList.toggle('on', p.cue[deck])
      })
    }
    control('crossfader', p.crossfader, false)
    const cue = Math.round((1 - p.headphoneMix) * 100)
    const words = cue === 0 ? 'Headphones: master' : `Headphones: ${cue}% cue`
    put('phones', words, (el) => (el.textContent = words))
  })

  return (
    <section className="mixer" aria-label="Mixer, showing the controller" ref={root}>
      <div className="channels">
        {DECKS.map((deck) => (
          <div className={`channel ${deck === 0 ? 'a' : 'b'}`} key={deck}>
            <div className="ch-head">
              <strong>{deck === 0 ? 'A' : 'B'}</strong>
              <span className="chip" data-part={`cue${deck}`}>
                Cue off
              </span>
            </div>
            <div className="knobs">
              {KNOBS.map(([knob, label]) => (
                <div className="knob" key={knob}>
                  {label}
                  <div className="track-bar" data-part={knob + deck}>
                    <i />
                  </div>
                </div>
              ))}
            </div>
            <div className="fader" data-part={`fader${deck}`}>
              <div className="level" data-part={`level${deck}`} />
              <div className="cap" />
            </div>
          </div>
        ))}
      </div>
      <div className="cross">
        <div className="rail" data-part="crossfader">
          <i />
        </div>
        <div className="ends">
          <span className="ea">A</span>
          <span className="mid" data-part="phones" />
          <span className="eb">B</span>
        </div>
      </div>
    </section>
  )
}
