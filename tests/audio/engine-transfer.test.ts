/// <reference types="vite/client" />
import { expect, test } from 'vitest'
import { Engine } from '../../src/audio/engine'

test.each(['sampleLoad', 'preview'] as const)(
  '%s transfers each audio buffer once and preserves both channels',
  (type) => {
    const engine = new Engine()
    const stereo = new Float32Array([0.25, 0.5, -0.5, -0.25])
    const channels = [stereo.subarray(0, 2), stereo.subarray(2)]
    // Exercise the same ownership transfer as postMessage without starting an audio device.
    engine['post'] = (request, transfer) => {
      const received = structuredClone(request, { transfer })
      expect(received).toMatchObject({
        type: 'cmd',
        cmd: {
          type,
          channels: [new Float32Array([0.25, 0.5]), new Float32Array([-0.5, -0.25])]
        }
      })
    }
    if (type === 'sampleLoad') engine.send({ type, slot: 0, channels, sampleRate: 48000 })
    else engine.send({ type, headphones: true, loop: false, channels, sampleRate: 48000 })
    expect(stereo.byteLength).toBe(0)
  }
)
