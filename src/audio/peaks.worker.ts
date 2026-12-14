/// <reference lib="webworker" />
// Works out waveform shapes off the main thread. The audio is handed in and
// handed straight back (moved, not copied), so the page never stalls.
import { computePeaks } from './peaks'

export interface PeaksRequest {
  id: number
  channels: Float32Array[]
  zoomSamplesPerBucket: number
  overviewBuckets: number
}
export interface PeaksReply {
  id: number
  channels: Float32Array[]
  zoom: { min: Float32Array; max: Float32Array; samplesPerBucket: number }
  overview: { min: Float32Array; max: Float32Array; samplesPerBucket: number }
}

onmessage = (ev: MessageEvent<PeaksRequest>): void => {
  const { id, channels, zoomSamplesPerBucket, overviewBuckets } = ev.data
  const length = channels.length === 0 ? 0 : channels[0].length
  const zoom = computePeaks(channels, zoomSamplesPerBucket)
  const overview = computePeaks(channels, Math.max(1, Math.ceil(length / overviewBuckets)))
  const reply: PeaksReply = { id, channels, zoom, overview }
  postMessage(reply, [
    ...channels.map((c) => c.buffer as ArrayBuffer),
    zoom.min.buffer as ArrayBuffer,
    zoom.max.buffer as ArrayBuffer,
    overview.min.buffer as ArrayBuffer,
    overview.max.buffer as ArrayBuffer
  ])
}
