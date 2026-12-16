/// <reference lib="webworker" />
// Works out waveform shapes off the main thread. The audio is handed in and
// handed straight back (moved, not copied), so the page never stalls.
import { findBeatGrid, type BeatGrid } from './beatgrid'
import { computePeaks } from './peaks'

export interface PeaksRequest {
  id: number
  channels: Float32Array[]
  sampleRate: number
  zoomSamplesPerBucket: number
  overviewBuckets: number
}
export interface PeaksReply {
  id: number
  channels: Float32Array[]
  /** Null when no steady beat was found. */
  grid: BeatGrid | null
  zoom: { min: Float32Array; max: Float32Array; samplesPerBucket: number }
  overview: { min: Float32Array; max: Float32Array; samplesPerBucket: number }
}

onmessage = (ev: MessageEvent<PeaksRequest>): void => {
  const { id, channels, sampleRate, zoomSamplesPerBucket, overviewBuckets } = ev.data
  const length = channels.length === 0 ? 0 : channels[0].length
  const zoom = computePeaks(channels, zoomSamplesPerBucket)
  const overview = computePeaks(channels, Math.max(1, Math.ceil(length / overviewBuckets)))
  const reply: PeaksReply = { id, channels, grid: findBeatGrid(channels, sampleRate), zoom, overview }
  postMessage(reply, [
    ...channels.map((c) => c.buffer as ArrayBuffer),
    zoom.min.buffer as ArrayBuffer,
    zoom.max.buffer as ArrayBuffer,
    overview.min.buffer as ArrayBuffer,
    overview.max.buffer as ArrayBuffer
  ])
}
