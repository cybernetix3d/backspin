import { useState } from 'react'
import { BUILD_PADS, laneAt, type BuildRecipe, type LaneName } from '../../shared/build'
import { BARS, LANES, STEPS } from './studioModel'

interface Props {
  recipe: BuildRecipe
  change: (recipe: BuildRecipe) => void
  head: React.RefObject<HTMLDivElement | null> | null
}

export function BuildCurve({ recipe, change, head }: Props): React.JSX.Element {
  const [lane, setLane] = useState<LaneName>(
    recipe.kind === 'riser'
      ? 'noise'
      : recipe.kind === 'roll'
        ? 'roll'
        : recipe.kind === 'wash'
          ? 'reverb'
          : 'highpass'
  )
  const points = recipe.lanes[lane]
  const steps = STEPS[lane]
  // Stepped FX hold their final value until the drop. A point exactly at the drop would be inaudible.
  const values = Array.from({ length: steps ? 8 : 9 }, (_, i) =>
    !points && lane === 'echoBeats' ? 1 : laneAt(lane, points, i / 8)
  )
  const max = steps ? steps.length - 1 : 100
  const level = (v: number): number => (steps ? steps.indexOf(v) : v * 100)
  const label = (v: number): string =>
    steps ? (v === 0 ? 'Off' : v === 1 ? '1' : '1/' + Math.round(1 / v)) : Math.round(v * 100) + '%'
  const curve = values
    .map(
      (v, i) =>
        (i === 0 ? 'M' : steps ? 'V' : 'L') +
        (steps && i > 0 ? '' : i * 12.5 + ' ') +
        (100 - (level(v) * 100) / max) +
        (steps ? ' H' + (i + 1) * 12.5 : '')
    )
    .join(' ')
  const edit = (index: number, value: number): void => {
    const next = values.map(
      (v, i) => [i / 8, i === index ? (steps ? steps[value] : value / 100) : v] as const
    )
    change({ ...recipe, lanes: { ...recipe.lanes, [lane]: next } })
  }
  const clear = (): void => {
    const lanes = { ...recipe.lanes }
    delete lanes[lane]
    change({ ...recipe, lanes })
  }
  return (
    <>
      <div className="pe-row">
        <label>
          Template
          <select
            title="Start from one of these shapes. It replaces the points you have drawn"
            value={recipe.kind}
            onChange={(e) => {
              const base = BUILD_PADS.find((p) => p.kind === e.target.value)!
              change({ ...base, bars: recipe.bars, name: recipe.name })
            }}
          >
            {BUILD_PADS.slice(0, 4).map((p) => (
              <option value={p.kind} key={p.kind}>
                {p.kind.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <span className="pe-space" />
        <span title="How long the build-up runs before the drop">Bars</span>
        {BARS.map((n) => (
          <button
            key={n}
            aria-pressed={n === recipe.bars}
            onClick={() => change({ ...recipe, bars: n })}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="pe-automation">
        <div className="pe-lanes">
          {(Object.keys(LANES) as LaneName[]).map((id) => (
            <button key={id} aria-pressed={id === lane} onClick={() => setLane(id)}>
              <i data-lit={!!recipe.lanes[id]} />
              {LANES[id]}
            </button>
          ))}
        </div>
        <div className="pe-plot">
          <div className="pe-row">
            <strong>{LANES[lane]}</strong>
            <span>
              {lane === 'echoBeats' && !recipe.lanes.echo
                ? 'Set an echo level to hear it'
                : lane === 'noisePitch' && !recipe.lanes.noise
                  ? 'Set a noise level to hear it'
                  : steps
                    ? 'Length in beats'
                    : 'Drag a point to set the level'}
            </span>
            <span className="pe-space" />
            <button onClick={clear} disabled={!points}>
              Clear lane
            </button>
          </div>
          <div className="pe-graph">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path fill="var(--pe-tint)" d={curve + ' L100 100 H0 Z'} />
              <path
                stroke="var(--pe-color)"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
                fill="none"
                d={curve}
              />
            </svg>
            {values.map((v, i) => (
              <div className="pe-node" key={i} style={{ left: i * 12.5 + '%' }}>
                <span>{label(v)}</span>
                <input
                  type="range"
                  aria-label={LANES[lane] + ' point ' + (i + 1)}
                  aria-valuetext={label(v)}
                  min={0}
                  max={max}
                  step={1}
                  value={Math.round(level(v))}
                  onChange={(e) => edit(i, e.target.valueAsNumber)}
                />
              </div>
            ))}
            {head && <div ref={head} className="pe-head" />}
            <div className="pe-axis">
              <span>Start</span>
              <span>½</span>
              <span>Drop</span>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
