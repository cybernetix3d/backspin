import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BUILD_PADS, type BuildRecipe } from '../../shared/build'
import type { Session } from './session'
import type { SampleClip } from './sampler'
import { BuildCurve } from './BuildCurve'
import { HelpLink } from './Help'
import { isHelpKey, openHelp } from './helpOpen'
import { SampleWave } from './SampleWave'
import {
  cutClip,
  fromClip,
  initialTrim,
  programKey,
  regionAt,
  seconds,
  testBeat,
  type StudioSource
} from './studioModel'
import { useFrame } from './useFrame'
import './styles/padEditor.css'

export function PadEditorButton({ session }: { session: Session }): React.JSX.Element {
  const [path, open] = useState<string | null>(null)
  useEffect(() => session.onEditSample(open), [session])
  return (
    <>
      <button
        className="pe-launch"
        onClick={() => open('')}
        title="Cut samples and program PAD FX2"
      >
        <svg
          width="17"
          height="16"
          viewBox="0 0 17 16"
          aria-hidden="true"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M2 6v4 M5 3v10 M8 0v16 M11 5v6 M14 3v10" />
        </svg>
        Pad editor
      </button>
      {path !== null &&
        createPortal(
          <PadEditor session={session} path={path} close={() => open(null)} />,
          document.body
        )}
    </>
  )
}

interface Props {
  session: Session
  path: string
  close: () => void
}

function PadEditor({ session, path, close }: Props): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const {
    sampler,
    engine,
    perf: { builds }
  } = session
  const [fx, setFx] = useState(false)
  const [slot, setSlot] = useState(() => Math.max(0, sampler.slots.indexOf(null)))
  const [pad, setPad] = useState(0)
  const [drafts, setDrafts] = useState(() => builds.recipes.slice())
  const recipe = drafts[pad]
  const [source, setSource] = useState(() => fromClip(testBeat(128), { bpm: 128, firstBeatSec: 0 }))
  const [region, setRegion] = useState(() => ({ start: 0, end: seconds(source) }))
  const [trim, setTrim] = useState(initialTrim)
  const [name, setName] = useState(source.name)
  const [sourceId, setSourceId] = useState(0)
  const [loop, setLoop] = useState(false)
  const [useCut, setUseCut] = useState(false)
  const [bpm, setBpm] = useState(128)
  const output = session.view.output
  const four = (output?.channels ?? 0) >= 4
  const [phones, setPhones] = useState(four)
  const [loading, setLoading] = useState(!!path)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState<'replace' | 'clear' | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [beatsLeft, setBeatsLeft] = useState<number | null>(null)
  const head = useRef<HTMLDivElement>(null)
  const clock = useRef<{ start: number; duration: number; cycle: number } | null>(null)
  const request = useRef(0)
  const [version, setVersion] = useState(sampler.version)
  const chosen = session.library.view.chosen

  const stop = useCallback(() => {
    if (clock.current) engine.send({ type: 'previewStop' })
    clock.current = null
    setBeatsLeft(null)
  }, [engine])
  const reset = useCallback(() => {
    stop()
    setConfirm(null)
    setError('')
    setStatus('')
  }, [stop])
  useFrame((now) => {
    if (version !== sampler.version) setVersion(sampler.version)
    if (!clock.current) return
    const { start, duration, cycle } = clock.current
    const elapsed = Math.max(0, (now - start) / 1000)
    if (!loop && elapsed >= cycle) {
      clock.current = null
      setBeatsLeft(null)
      return
    }
    // Move only the playhead on each frame. React updates the countdown once per beat.
    const fraction = Math.min(1, (elapsed % cycle) / duration)
    const position = !fx && trim.reverse ? 1 - fraction : fraction
    if (head.current) head.current.style.left = 100 * position + '%'
    const remaining = Math.ceil((1 - fraction) * recipe.bars * 4)
    if (fx && beatsLeft !== remaining) setBeatsLeft(remaining)
  })
  useEffect(() => {
    let previous = engine.output
    return engine.onOutput((next) => {
      // A latency update on the same device must not interrupt an audition.
      if (next?.deviceName !== previous?.deviceName || next?.channels !== previous?.channels) {
        reset()
        setPhones((next?.channels ?? 0) >= 4)
      }
      previous = next
    })
  }, [engine, reset])
  const load = useCallback(
    async (input: string | number, at = 0) => {
      const token = ++request.current
      reset()
      setLoading(true)
      try {
        let next: StudioSource
        if (typeof input === 'number') {
          const clip = await sampler.readClip(input)
          if (!clip) throw new Error('Could not read that pad.')
          next = fromClip(clip)
        } else next = await session.sampleSource(input)
        if (token !== request.current) return
        const length =
          typeof input === 'number' || seconds(next) <= 8
            ? seconds(next)
            : next.grid
              ? 240 / next.grid.bpm
              : 4
        setSource(next)
        setSourceId(token)
        setName(next.name.slice(0, 36))
        setRegion(regionAt(seconds(next), at, length))
        setTrim(typeof input === 'number' ? { ...initialTrim, fadeIn: 0, fadeOut: 0 } : initialTrim)
        if (next.grid) setBpm(Math.max(60, Math.min(200, Math.round(next.grid.bpm))))
      } catch (err) {
        if (token === request.current)
          setError(err instanceof Error ? err.message : 'Could not load audio.')
      } finally {
        if (token === request.current) setLoading(false)
      }
    },
    [session, sampler, reset]
  )
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    const timer = window.setTimeout(() => {
      if (path) void load(path)
    }, 0)
    return () => {
      window.clearTimeout(timer)
      stop()
      el.close()
    }
  }, [load, path, stop])

  const clip = (): SampleClip => cutClip(source, region, trim, name)
  const preview = (): void => {
    if (clock.current) return stop()
    reset()
    try {
      const audio = fx && !useCut ? testBeat(bpm) : clip()
      const duration = fx ? (recipe.bars * 240) / bpm : seconds(audio)
      engine.send({
        type: 'preview',
        channels: audio.channels,
        sampleRate: audio.sampleRate,
        headphones: phones,
        loop,
        build: fx ? { bpm, recipe } : undefined
      })
      clock.current = { start: performance.now(), duration, cycle: duration + (fx ? 60 / bpm : 0) }
      setBeatsLeft(recipe.bars * 4)
    } catch {
      setError('Could not start preview. Check the audio output.')
    }
  }
  const edit = (next: BuildRecipe): void => {
    reset()
    setDrafts(drafts.map((old, i) => (i === pad ? next : old)))
  }
  const assigned = sampler.slots[slot]
  const save = async (): Promise<void> => {
    reset()
    if (!fx && assigned && !confirm) {
      setConfirm('replace')
      return
    }
    setSaving(true)
    try {
      if (fx) {
        const next = { ...recipe, name: recipe.name?.trim() || undefined }
        localStorage.setItem(programKey(pad), JSON.stringify(next))
        builds.setRecipe(pad, next)
        setDrafts(drafts.map((old, i) => (i === pad ? builds.recipes[i] : old)))
      } else if (confirm === 'clear') {
        if (!sampler.clear(slot)) throw new Error('Could not clear pad.')
      } else await sampler.saveClip(slot, clip())
      setStatus(
        (confirm === 'clear' ? 'Cleared pad ' : 'Saved to pad ') + (fx ? pad + 1 : slot + 1)
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save pad.')
    } finally {
      setSaving(false)
    }
  }
  const ready = fx || !loading
  const canPreview = output && (!loading || (fx && !useCut)) && !saving
  const playing = beatsLeft !== null
  const pads = fx ? drafts.map((p) => p.name || p.kind.toUpperCase()) : sampler.slots
  const guide = { topic: 'pad-editor', section: fx ? 'Program a build-up' : 'Cut a sample' }
  return (
    <dialog
      ref={dialog}
      role="dialog"
      aria-label="Pad editor"
      className="pe"
      data-fx={fx}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (isHelpKey(e)) {
          e.preventDefault()
          openHelp(guide)
          return
        }
        if (
          e.code === 'Space' &&
          !(
            e.target instanceof HTMLInputElement ||
            e.target instanceof HTMLButtonElement ||
            e.target instanceof HTMLSelectElement
          )
        ) {
          e.preventDefault()
          if (!e.repeat && canPreview) preview()
        }
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        const file = e.dataTransfer.files[0]
        if (file && !saving && !loading) {
          setFx(false)
          void load(window.api.pathForFile(file))
        }
      }}
    >
      <div className="pe-row pe-header">
        <h2>Pad editor</h2>
        {['Samples', 'PAD FX2'].map((title, i) => (
          <button
            key={title}
            disabled={saving}
            aria-pressed={fx === !!i}
            onClick={() => {
              reset()
              setFx(!!i)
            }}
          >
            {title}
          </button>
        ))}
        <span className="pe-space" />
        <span title="The pad mode these pads play in">{fx ? 'SHIFT + PAD FX' : 'SAMPLER'}</span>
        <HelpLink about="the pad editor" to={guide} />
        <button aria-label="Close pad editor" onClick={close}>
          ×
        </button>
      </div>
      <fieldset disabled={saving}>
        {fx ? (
          <BuildCurve
            key={pad + '-' + recipe.kind}
            recipe={recipe}
            change={edit}
            head={playing ? head : null}
          />
        ) : (
          <>
            <div className="pe-row">
              <span>Source</span>
              <button
                disabled={loading}
                onClick={async () => {
                  const [file] = await window.api.pickAudioFiles()
                  if (file) void load(file)
                }}
              >
                Open file…
              </button>
              <button
                title="Cut from the track chosen in the library"
                disabled={!chosen || loading}
                onClick={() => chosen && void load(chosen)}
              >
                Selected track
              </button>
              {session.view.decks.map(({ track }, i) => (
                <button
                  key={i}
                  title="Cut from the deck playhead"
                  disabled={!track || loading}
                  onClick={() => track && void load(track.path, engine.state[i].positionSec)}
                >
                  Deck {i ? 'B' : 'A'}
                </button>
              ))}
              <span className="pe-space" />
              <span>{loading ? 'Reading audio…' : 'Or drop an audio file here'}</span>
            </div>
            <SampleWave
              key={sourceId}
              source={source}
              region={region}
              change={(next) => {
                reset()
                setRegion(next)
              }}
              head={playing ? head : null}
            />
            <div className="pe-row pe-settings">
              {(['fadeIn', 'fadeOut', 'gain'] as const).map((key, i) => (
                <label
                  key={key}
                  title={
                    [
                      'Ease the start in, so it does not click',
                      'Ease the end out, so it does not click',
                      'Make the cut louder or quieter'
                    ][i]
                  }
                >
                  {['Fade in', 'Fade out', 'Gain'][i]}
                  <input
                    type="range"
                    min={i === 2 ? -24 : 0}
                    max={i === 2 ? 12 : 500}
                    value={trim[key]}
                    onChange={(e) => {
                      reset()
                      setTrim({ ...trim, [key]: e.target.valueAsNumber })
                    }}
                  />
                  <output>
                    {trim[key]} {i === 2 ? 'dB' : 'ms'}
                  </output>
                </label>
              ))}
              <button
                title="Play the cut backwards"
                aria-pressed={trim.reverse}
                onClick={() => {
                  reset()
                  setTrim({ ...trim, reverse: !trim.reverse })
                }}
              >
                Reverse
              </button>
            </div>
          </>
        )}
        <div className="pe-row pe-monitor">
          <button
            className="pe-play"
            title="Start or stop with the space bar"
            aria-pressed={playing}
            disabled={!canPreview}
            onClick={preview}
          >
            {playing ? '■  Stop' : fx ? '▶  Test build' : '▶  Preview'}
          </button>
          <button
            title="Repeat the preview. This does not change the saved pad"
            aria-pressed={loop}
            onClick={() => {
              reset()
              setLoop(!loop)
            }}
          >
            Loop
          </button>
          {!fx && (
            <button
              title="Move forward by one cut and select the next empty pad"
              disabled={loading || seconds(source) - region.end < 0.01}
              onClick={() => {
                reset()
                const length = Math.min(region.end - region.start, seconds(source) - region.end)
                setRegion(regionAt(seconds(source), region.end, length))
                for (let n = 1; n < sampler.slots.length; n++) {
                  const next = (slot + n) % sampler.slots.length
                  if (!sampler.slots[next]) {
                    setSlot(next)
                    return
                  }
                }
              }}
            >
              Next cut →
            </button>
          )}
          {fx && (
            <>
              <select
                aria-label="Preview source"
                value={useCut ? 'cut' : 'beat'}
                onChange={(e) => {
                  reset()
                  setUseCut(e.target.value === 'cut')
                }}
              >
                <option value="beat">Test beat</option>
                <option value="cut">Cut · {name || source.name}</option>
              </select>
              <label>
                <input
                  aria-label="Preview tempo"
                  type="number"
                  min="60"
                  max="200"
                  defaultValue={bpm}
                  key={source.name}
                  onBlur={(e) => {
                    const value = Math.round(
                      Math.min(200, Math.max(60, Number(e.target.value) || bpm))
                    )
                    e.target.value = String(value)
                    reset()
                    setBpm(value)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                  }}
                />
                BPM
              </label>
              <strong>
                {beatsLeft === 0 ? 'DROP' : (beatsLeft ?? recipe.bars * 4) + ' beats'}
              </strong>
            </>
          )}
          <span className="pe-space" />
          {four ? (
            <select
              aria-label="Preview output"
              value={phones ? 'phones' : 'master'}
              onChange={(e) => {
                reset()
                setPhones(e.target.value === 'phones')
              }}
            >
              <option value="phones">Headphones 3/4</option>
              <option value="master">Master 1/2</option>
            </select>
          ) : (
            <span>{output ? 'Preview on master 1/2' : 'No audio output'}</span>
          )}
        </div>
        <div className="pe-pads">
          {pads.map((label, i) => (
            <button
              key={i}
              aria-pressed={i === (fx ? pad : slot)}
              title={label || 'Empty'}
              onClick={() => {
                reset()
                if (fx) setPad(i)
                else setSlot(i)
              }}
            >
              <b>{i + 1}</b>
              {fx && (
                <small>
                  {drafts[i] !== builds.recipes[i] ? 'Edited' : drafts[i].bars + ' bars'}
                </small>
              )}
              <span>{label || 'Empty'}</span>
            </button>
          ))}
        </div>
        <div className="pe-row pe-save">
          {confirm ? (
            <>
              <strong>
                {confirm === 'clear' ? 'Clear' : 'Replace'} “{assigned}” on pad {slot + 1}?
              </strong>
              <button onClick={reset}>Cancel</button>
            </>
          ) : (
            <>
              <label>
                Pad name
                <input
                  type="text"
                  maxLength={fx ? 10 : 36}
                  placeholder={fx ? recipe.kind.toUpperCase() : source.name}
                  value={fx ? (recipe.name ?? '') : name}
                  onChange={(e) => {
                    if (fx) edit({ ...recipe, name: e.target.value })
                    else {
                      reset()
                      setName(e.target.value)
                    }
                  }}
                />
              </label>
              {fx ? (
                <button
                  title="Put back the build-up this pad came with"
                  onClick={() => edit(BUILD_PADS[pad])}
                >
                  Restore preset
                </button>
              ) : (
                assigned && (
                  <>
                    <button disabled={loading} onClick={() => void load(slot)}>
                      Edit pad {slot + 1}
                    </button>
                    <button
                      onClick={() => {
                        reset()
                        setConfirm('clear')
                      }}
                    >
                      Clear
                    </button>
                  </>
                )
              )}
            </>
          )}
          <span className="pe-space" />
          <span role="status">{status}</span>
          <button className="pe-primary" onClick={() => void save()} disabled={!ready}>
            {confirm
              ? confirm === 'clear'
                ? 'Clear pad'
                : 'Replace pad'
              : 'Save to pad ' + (fx ? pad + 1 : slot + 1)}
          </button>
        </div>
        {error && <div role="alert">{error}</div>}
      </fieldset>
    </dialog>
  )
}
