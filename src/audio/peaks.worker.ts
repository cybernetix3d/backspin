/// <reference lib="webworker" />
// Works out waveform shapes, tempo and key off the main thread. The audio is
// handed in and handed straight back (moved, not copied), so the page never stalls.
import { computeBands, shrinkBands, type Bands } from './bands'
import { findBeatGrid, type BeatGrid } from './beatgrid'
import { findKey } from './key'

export interface PeaksRequest {
  id: number
  channels: Float32Array[]
  sampleRate: number
  zoomSamplesPerBucket: number
  overviewPoints: number
  /** Finding the key takes a moment, so it is skipped when already known. */
  wantKey: boolean
}
export interface PeaksReply {
  id: number
  channels: Float32Array[]
  /** Null when no steady beat was found. */
  grid: BeatGrid | null
  /** Null when there is no clear key, or it was not asked for. */
  key: number | null
  zoom: Bands
  overview: Bands
}

const buffers = ({ low, mid, high }: Bands): ArrayBuffer[] =>
  [low, mid, high].map((b) => b.buffer as ArrayBuffer)

onmessage = (ev: MessageEvent<PeaksRequest>): void => {
  const { id, channels, sampleRate, zoomSamplesPerBucket, overviewPoints, wantKey } = ev.data
  const zoom = computeBands(channels, sampleRate, zoomSamplesPerBucket)
  const overview = shrinkBands(zoom, overviewPoints)
  const key = wantKey ? findKey(channels, sampleRate) : null
  const reply: PeaksReply = {
    id,
    channels,
    grid: findBeatGrid(channels, sampleRate),
    key,
    zoom,
    overview
  }
  postMessage(reply, [
    ...channels.map((c) => c.buffer as ArrayBuffer),
    ...buffers(zoom),
    ...buffers(overview)
  ])
}
