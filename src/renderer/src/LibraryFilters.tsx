// The filter strip above the track list: key match and tempo against the deck, a tempo range,
// stars and colour tags. Chips wrap onto a second line rather than scroll out of sight.
import { useState } from 'react'
import { keyName, wheelName } from '../../shared/key'
import { TRACK_COLOURS } from '../../shared/library'
import type { LibraryView } from './library'
import type { Session } from './session'
import { bpmRange, NEAR_STEPS } from './trackFilter'

const DECK = ['A', 'B']

/** A typed tempo, or null for an empty or unusable box. */
const typedBpm = (text: string): number | null => {
  const n = Number(text.replace(',', '.'))
  return text.trim() === '' || !Number.isFinite(n) || n <= 0 ? null : n
}

export function LibraryFilters({
  session,
  view
}: {
  session: Session
  view: LibraryView
}): React.JSX.Element {
  const { library } = session
  const { filter: f, reference: ref } = view
  const [min, setMin] = useState(f.bpmMin === null ? '' : String(f.bpmMin))
  const [max, setMax] = useState(f.bpmMax === null ? '' : String(f.bpmMax))
  const near = f.nearPct !== null
  const range = bpmRange(f, ref)

  const keyText =
    ref === null
      ? 'load a track to match'
      : ref.key === null
        ? `deck ${DECK[ref.deck]} has no key yet`
        : `with ${wheelName(ref.key)} ${keyName(ref.key)} on ${DECK[ref.deck]}`

  return (
    <div className="filters" role="group" aria-label="Filters">
      <button
        type="button"
        className={`chip-key c-grid${f.keyMatch ? ' on' : ''}`}
        aria-pressed={f.keyMatch}
        title="Only keys that mix: the same key, one step round the key wheel, or its relative major or minor"
        onClick={() => library.setFilter({ keyMatch: !f.keyMatch })}
      >
        Key match <small>{keyText}</small>
      </button>

      <span className="filter-group" role="group" aria-label="Tempo">
        <span className="filter-label">BPM</span>
        {NEAR_STEPS.map((pct) => (
          <button
            type="button"
            key={pct}
            className={`chip-key c-grid${f.nearPct === pct ? ' on' : ''}`}
            aria-pressed={f.nearPct === pct}
            title={
              ref?.bpm == null
                ? 'Load a track with a beat grid to match its tempo'
                : `Within ${pct}% of deck ${DECK[ref.deck]}'s ${ref.bpm.toFixed(1)} BPM`
            }
            onClick={() => library.setFilter({ nearPct: f.nearPct === pct ? null : pct })}
          >
            ±{pct}%
          </button>
        ))}
        <input
          aria-label="Lowest BPM"
          inputMode="decimal"
          placeholder={near && range !== null ? range.min.toFixed(0) : 'from'}
          disabled={near}
          value={near ? '' : min}
          onChange={(ev) => {
            setMin(ev.target.value)
            library.setFilter({ bpmMin: typedBpm(ev.target.value) })
          }}
          onKeyDown={(ev) => ev.stopPropagation()}
        />
        <span className="dash" aria-hidden="true">
          –
        </span>
        <input
          aria-label="Highest BPM"
          inputMode="decimal"
          placeholder={near && range !== null ? range.max.toFixed(0) : 'to'}
          disabled={near}
          value={near ? '' : max}
          onChange={(ev) => {
            setMax(ev.target.value)
            library.setFilter({ bpmMax: typedBpm(ev.target.value) })
          }}
          onKeyDown={(ev) => ev.stopPropagation()}
        />
      </span>

      <span className="filter-group" role="group" aria-label="Stars">
        <span className="filter-label">Stars</span>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            type="button"
            key={n}
            className={`star${n <= f.minRating ? ' on' : ''}`}
            aria-pressed={n <= f.minRating}
            aria-label={`At least ${n} star${n === 1 ? '' : 's'}`}
            title={`At least ${n} star${n === 1 ? '' : 's'}`}
            onClick={() => library.setFilter({ minRating: f.minRating === n ? 0 : n })}
          >
            ★
          </button>
        ))}
      </span>

      <span className="filter-group" role="group" aria-label="Colour tags">
        <span className="filter-label">Colour</span>
        {TRACK_COLOURS.map((c, i) => {
          const on = f.colours.includes(i)
          return (
            <button
              type="button"
              key={c.name}
              className={`swatch-key${on ? ' on' : ''}`}
              style={{ '--tag': c.hex } as React.CSSProperties}
              aria-pressed={on}
              aria-label={c.name}
              title={c.name}
              onClick={() =>
                library.setFilter({
                  colours: on ? f.colours.filter((x) => x !== i) : [...f.colours, i]
                })
              }
            />
          )
        })}
      </span>

      <button
        type="button"
        className="clear"
        onClick={() => {
          setMin('')
          setMax('')
          library.clearFilter()
        }}
      >
        Clear filters
      </button>
    </div>
  )
}
