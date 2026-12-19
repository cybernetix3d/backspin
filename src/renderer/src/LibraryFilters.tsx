// The filter strip above the track list. Genre and group choices open over the list.
import { useId, useState } from 'react'
import { keyName, wheelName } from '../../shared/key'
import { tagNames, TRACK_COLOURS } from '../../shared/library'
import type { LibraryStore, LibraryView } from './library'
import type { Session } from './session'
import { bpmRange, NEAR_STEPS } from './trackFilter'
import './styles/tagFilters.css'

const DECK = ['A', 'B']

function TagFilter({
  library,
  field
}: {
  library: LibraryStore
  field: 'genres' | 'groups'
}): React.JSX.Element {
  const id = useId()
  const [choices, setChoices] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const label = field === 'genres' ? 'Genre' : 'Groups'
  const none = field === 'genres' ? 'No genre' : 'No group'
  const selected = library.view.filter[field]
  const display = selected.map((name) => name || none)
  const match = search.trim().toLowerCase()
  const options = choices.filter((name) => (name || none).toLowerCase().includes(match))
  const change = (next: string[]): void => library.setFilter({ [field]: next })
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        className={`chip-key tag-trigger c-grid${selected.length ? ' on' : ''}`}
        title={display.join(', ') || `Filter by ${field}`}
        aria-label={`Filter by ${field}${selected.length ? ', ' + display.join(', ') : ''}`}
        onClick={() => {
          // Keep selected filters available even if their last matching track was edited.
          setChoices(['', ...tagNames([...selected, ...library.tagOptions(field)])])
          setSearch('')
        }}
      >
        <span>{display[0] ?? label}</span>
        {selected.length > 1 ? `+${selected.length - 1}` : null}
        <i aria-hidden="true" />
      </button>
      <div
        popover="auto"
        id={id}
        className="tag-picker"
        role="group"
        aria-label={`Filter by ${field}`}
        onKeyDown={(ev) => ev.stopPropagation()}
      >
        <header>
          {label}
          <button type="button" disabled={!selected.length} onClick={() => change([])}>
            Clear
          </button>
        </header>
        {choices.length > 7 ? (
          <input
            type="search"
            aria-label={`Find ${field}`}
            placeholder={`Find ${field}`}
            value={search}
            onChange={(ev) => setSearch(ev.target.value)}
          />
        ) : null}
        <div className="tag-options">
          {options.map((name) => {
            const index = selected.findIndex((v) => v.toLowerCase() === name.toLowerCase())
            return (
              <label key={name}>
                <input
                  type="checkbox"
                  checked={index >= 0}
                  onChange={() =>
                    change(
                      index >= 0 ? selected.filter((_, i) => i !== index) : [...selected, name]
                    )
                  }
                />
                {name || none}
              </label>
            )
          })}
          {!options.length ? <p>No matches</p> : null}
        </div>
        <p>
          {choices.length === 1
            ? `Right-click tracks and choose ${label} to add ${field}.`
            : 'Matches any selected option.'}
        </p>
      </div>
    </>
  )
}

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

      <TagFilter library={library} field="genres" />
      <TagFilter library={library} field="groups" />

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
