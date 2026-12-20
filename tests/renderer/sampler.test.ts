import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { EngineCommand } from '../../src/shared/types'
import { SamplerSlots, type SampleClip } from '../../src/renderer/src/sampler'
import { deleteAudio, readAudio, storeAudio } from '../../src/renderer/src/sampleAudio'

vi.mock('../../src/renderer/src/sampleAudio', () => ({
  storeAudio: vi.fn(),
  deleteAudio: vi.fn(),
  readAudio: vi.fn()
}))

const data = new Map<number, SampleClip>()
const settings = new Map<string, string>()
const clip = (name: string): SampleClip => ({
  name,
  sampleRate: 44100,
  channels: [new Float32Array([1, 0, -1])]
})
const sent: EngineCommand[] = []
const engine = {
  output: null,
  onSampler: () => () => {},
  send: (cmd: EngineCommand): void => {
    // Match the ownership transfer to the audio worker, including detaching buffers.
    const transfer = cmd.type === 'sampleLoad' ? cmd.channels.map((c) => c.buffer) : []
    sent.push(structuredClone(cmd, { transfer }))
  }
}

beforeEach(() => {
  sent.length = 0
  data.clear()
  settings.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => settings.get(key) ?? null,
    setItem: (key: string, value: string) => settings.set(key, value)
  })
  let id = 0
  vi.mocked(storeAudio).mockImplementation(async (audio) => {
    data.set(++id, structuredClone(audio))
    return id
  })
  vi.mocked(readAudio).mockImplementation(async (key) => structuredClone(data.get(key)))
  vi.mocked(deleteAudio).mockImplementation(async (key) => {
    data.delete(key)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

test('saves just the stereo cut, leaving the editor and later reads independent of the engine', async () => {
  const bank = new SamplerSlots(engine)
  const track = new Float32Array([9, 1, 2, 3, 4, 9])
  const cut = {
    name: 'Voice',
    channels: [track.subarray(1, 3), track.subarray(3, 5)],
    sampleRate: 48000
  }
  await bank.saveClip(5, cut)
  expect([...track]).toEqual([9, 1, 2, 3, 4, 9])
  expect(data.get(1)?.channels[0].buffer.byteLength).toBe(8)
  expect(sent[0]).toEqual({
    type: 'sampleLoad',
    slot: 5,
    sampleRate: 48000,
    channels: cut.channels
  })
  const restored = new SamplerSlots(engine)
  await vi.waitFor(() => expect(restored.slots[5]).toBe('Voice'))
  expect(sent[1]).toEqual(sent[0])
  const read = await restored.readClip(5)
  read!.channels[0][0] = -1
  expect(await restored.readClip(5)).toEqual(cut)
  restored.clear(5)
  expect(data.size).toBe(0)
  expect(await new SamplerSlots(engine).readClip(5)).toBeNull()
})

test('clearing or replacing a pad during a save cannot resurrect it or orphan the new cut', async () => {
  const bank = new SamplerSlots(engine)
  const pending = bank.saveClip(2, clip('First'))
  bank.clear(2)
  await expect(pending).rejects.toThrow('changed')
  expect(data.size).toBe(0)
  const earlier = bank.saveClip(2, clip('Second'))
  const later = bank.saveClip(2, clip('Third'))
  await expect(earlier).rejects.toThrow('changed')
  await later
  expect(await bank.readClip(2)).toEqual(clip('Third'))
  expect(data.size).toBe(1)
  expect(sent.map((c) => c.type)).toEqual(['sampleClear', 'sampleLoad'])
})

test('restoring or reloading a file keeps the 30 second limit and never rewrites other pads', async () => {
  const path = { path: 'long.wav', name: 'File' }
  settings.set('sampler', JSON.stringify([path]))
  vi.stubGlobal('window', { api: { readFile: async () => new ArrayBuffer(8) } })
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      async decodeAudioData(): Promise<Partial<AudioBuffer>> {
        return {
          duration: 45,
          length: 450,
          sampleRate: 10,
          numberOfChannels: 1,
          getChannelData: () => new Float32Array(450)
        }
      }
    }
  )
  const bank = new SamplerSlots(engine)
  await bank.saveClip(1, clip('Another'))
  expect((await bank.readClip(0))?.channels[0].length).toBe(300)
  expect(JSON.parse(settings.get('sampler')!)[0]).toEqual(path)
  expect(await bank.load(1, path.path, path.name)).toBe(true)
  expect(data.size).toBe(0)
  const restored = new SamplerSlots(engine)
  restored.clear(1)
  await vi.waitFor(() => expect(restored.slots[0]).toBe('File'))
  expect(restored.slots[1]).toBeNull()
})

test('a failed save keeps the old pad intact and discards unreferenced audio', async () => {
  const bank = new SamplerSlots(engine)
  await bank.saveClip(7, clip('Original'))
  vi.mocked(storeAudio).mockRejectedValueOnce(new Error('Quota'))
  await expect(bank.saveClip(7, clip('Replacement'))).rejects.toThrow('Quota')
  vi.stubGlobal('localStorage', {
    ...localStorage,
    setItem: () => {
      throw Error('Full')
    }
  })
  await expect(bank.saveClip(7, clip('New'))).rejects.toThrow('Full')
  expect(sent).toHaveLength(1)
  expect(data.size).toBe(1)
  expect(await bank.readClip(7)).toEqual(clip('Original'))
  expect(await new SamplerSlots(engine).readClip(7)).toEqual(clip('Original'))
})

test('a rejected audio transfer rolls the bank back to the previous cut', async () => {
  const send = vi.fn(engine.send)
  const bank = new SamplerSlots({ ...engine, send })
  await bank.saveClip(2, clip('Original'))
  send.mockImplementationOnce(() => {
    throw new Error('Transfer failed')
  })
  await expect(bank.saveClip(2, clip('Other'))).rejects.toThrow('Transfer failed')
  expect(bank.slots[2]).toBe('Original')
  expect(data.size).toBe(1)
  expect(await new SamplerSlots(engine).readClip(2)).toEqual(clip('Original'))
})

test('invalid slots and oversized or empty cuts never reach storage or playback', async () => {
  const bank = new SamplerSlots(engine)
  await expect(bank.saveClip(8, clip('Invalid'))).rejects.toThrow()
  await expect(bank.saveClip(0, { ...clip('Empty'), channels: [] })).rejects.toThrow()
  await expect(
    bank.saveClip(0, { ...clip('Long'), channels: [new Float32Array(44100 * 31)] })
  ).rejects.toThrow()
  expect(storeAudio).not.toHaveBeenCalled()
  expect(sent).toEqual([])
})
