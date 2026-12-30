import { useLayoutEffect, useRef, useState } from 'react'
import { drawBands } from './bandsDraw'
import { fitCanvas, formatTime } from './useFrame'
import { SAMPLE_SECONDS } from './sampler'
import { clamp, regionAt, seconds, type StudioSource, type Region } from './studioModel'

function Wave({
  source,
  left,
  span,
  overview = false
}: {
  source: StudioSource
  left: number
  span: number
  overview?: boolean
}): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current!
    const draw = (): void => {
      fitCanvas(canvas)
      const ctx = canvas.getContext('2d')!
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      const bands = overview ? source.overview : source.zoom
      const step = bands.samplesPerBucket / source.sampleRate
      // Make quiet vocal detail legible, without altering the audio being cut.
      const first = Math.max(0, Math.floor(left / step) - 1)
      const last = Math.min(bands.low.length - 1, Math.ceil((left + span) / step) + 1)
      let peak = 0.05
      for (let i = first; i <= last; i++)
        peak = Math.max(peak, bands.low[i], bands.mid[i], bands.high[i])
      ctx.save()
      ctx.translate(0, canvas.height / 2)
      ctx.scale(1, 1 / peak)
      ctx.translate(0, -canvas.height / 2)
      drawBands(ctx, bands, first, last, (i) => ((i * step - left) * canvas.width) / span)
      ctx.restore()
    }
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    draw()
    return () => observer.disconnect()
  }, [source, left, span, overview])
  return <canvas ref={ref} />
}

interface Props {
  source: StudioSource
  region: Region
  change: (region: Region) => void
  head: React.RefObject<HTMLDivElement | null> | null
}

export function SampleWave({ source, region, change, head }: Props): React.JSX.Element {
  const { grid } = source
  const duration = seconds(source)
  const [width, setWidth] = useState(Math.min(duration, 12))
  const [snap, setSnap] = useState(false)
  const [drag, setDrag] = useState<{
    side: 'start' | 'end' | 'move' | 'new'
    time: number
    region: Region
    left: number
    span: number
  } | null>(null)
  const { start, end } = region
  const size = end - start
  const span = drag?.span ?? Math.min(duration, Math.max(width, size * 1.1))
  const left = drag?.left ?? clamp((start + end - span) / 2, 0, duration - span)
  const pct = (time: number): string => ((time - left) * 100) / span + '%'
  const beat = grid ? 60 / grid.bpm : 0
  const quantize = (time: number): number =>
    grid && snap ? grid.firstBeatSec + Math.round((time - grid.firstBeatSec) / beat) * beat : time
  const setEdge = (side: 'start' | 'end', value: number): void => {
    const min = Math.min(duration, 0.01)
    if (side === 'start')
      change({ start: clamp(value, Math.max(0, end - SAMPLE_SECONDS), end - min), end })
    else
      change({ start, end: clamp(value, start + min, Math.min(duration, start + SAMPLE_SECONDS)) })
  }
  const timeAt = (
    event: React.PointerEvent<HTMLDivElement>,
    offset: number,
    length: number
  ): number => {
    const rect = event.currentTarget.getBoundingClientRect()
    return offset + length * clamp((event.clientX - rect.left) / rect.width, 0, 1)
  }
  const move = (event: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag
    if (!d) return
    const t = timeAt(event, d.left, d.span)
    const length = d.region.end - d.region.start
    if (d.side === 'move') change(regionAt(duration, quantize(d.region.start + t - d.time), length))
    else if (d.side === 'new') {
      const from = clamp(quantize(d.time), 0, duration)
      const to = clamp(quantize(t), 0, duration)
      change(regionAt(duration, Math.min(from, to), Math.abs(from - to)))
    } else setEdge(d.side, quantize(t))
  }
  const firstBeat = grid ? Math.ceil((left - grid.firstBeatSec) / beat) : 0
  return (
    <>
      <div className="pe-row pe-title">
        <strong title={source.name}>{source.name}</strong>
        <span>
          {formatTime(duration)} {grid && ' · ' + grid.bpm.toFixed(1) + ' BPM'}
        </span>
        <button disabled={span >= duration} onClick={() => setWidth(span * 2)}>
          −
        </button>
        <button onClick={() => setWidth(Math.max(size * 1.4, 0.1))}>Fit cut</button>
        <button
          disabled={span <= Math.max(size * 1.1, 0.1)}
          onClick={() => setWidth(Math.max(span / 2, 0.1))}
        >
          +
        </button>
      </div>
      <div
        className="pe-overview"
        title="Click to move the cut along the full track"
        onPointerDown={(e) => {
          const time = timeAt(e, 0, duration)
          change(regionAt(duration, quantize(time), size))
        }}
      >
        <Wave source={source} left={0} span={duration} overview />
        <div
          style={{ left: (left * 100) / duration + '%', width: (span * 100) / duration + '%' }}
        />
        <i style={{ left: (start * 100) / duration + '%', width: (size * 100) / duration + '%' }} />
      </div>
      <div
        className="pe-detail"
        title="Drag to select, move the selection or pull either edge to trim"
        onPointerDown={(e) => {
          const t = timeAt(e, left, span)
          const edge = (span * 12) / e.currentTarget.clientWidth
          const side =
            Math.min(Math.abs(t - start), Math.abs(t - end)) < edge
              ? t < (start + end) / 2
                ? 'start'
                : 'end'
              : t > start && t < end
                ? 'move'
                : 'new'
          setDrag({ side, time: t, region, left, span })
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={move}
        onLostPointerCapture={() => {
          setDrag(null)
        }}
      >
        <Wave source={source} left={left} span={span} />
        {grid &&
          span / beat < 120 &&
          Array.from({ length: Math.ceil(span / beat) }, (_, i) => (
            <i key={i} style={{ left: pct(grid.firstBeatSec + (firstBeat + i) * beat) }} />
          ))}
        <div className="pe-range" style={{ left: pct(start), width: (size * 100) / span + '%' }}>
          <b />
          <b />
          {head && <div ref={head} className="pe-head" />}
        </div>
        <div className="pe-axis">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i}>{formatTime(left + (i * span) / 6)}</span>
          ))}
        </div>
      </div>
      <div className="pe-row pe-trim">
        {(['start', 'end'] as const).map((side) => (
          <label key={side}>
            {side === 'start' ? 'In' : 'Out'} (s)
            <input
              type="number"
              step="0.001"
              min="0"
              max={duration}
              key={region[side]}
              defaultValue={region[side].toFixed(3)}
              onBlur={(e) => {
                if (Number.isFinite(e.target.valueAsNumber)) setEdge(side, e.target.valueAsNumber)
                e.target.value = region[side].toFixed(3)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
            />
          </label>
        ))}
        <strong>{size.toFixed(3)} s</strong>
        <span className="pe-space" />
        {grid ? (
          <>
            <button
              title="Keep the edges on the beats"
              aria-pressed={snap}
              onClick={() => setSnap(!snap)}
            >
              Snap
            </button>
            <span>Beats</span>
            {[1, 2, 4, 8, 16].map((n) => (
              <button
                key={n}
                title={`Make the cut ${n} beat${n === 1 ? '' : 's'} long`}
                disabled={n * beat > duration + 0.0001 || n * beat > SAMPLE_SECONDS}
                onClick={() => change(regionAt(duration, quantize(start), n * beat))}
              >
                {n}
              </button>
            ))}
          </>
        ) : (
          <span>Free trim · up to {SAMPLE_SECONDS} seconds</span>
        )}
      </div>
    </>
  )
}
