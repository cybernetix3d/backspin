// Run after building. Plays four tracks with auto mix in the real app, records the set, and times
// the beats in the recording. Uses its own library and leaves the DJ's alone. Takes about two minutes.
// CHECK_SHOTS=<folder> also saves screenshots.
/* eslint-disable @typescript-eslint/explicit-function-return-type -- plain JavaScript has none */
import assert from 'node:assert/strict'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'
import { _electron } from 'playwright-core'

const RATE = 44100
const SECONDS = 32
/** Each track has its own tick, so both can be heard apart while they are blended. */
const TRACKS = [
  { name: '1 First', bpm: 124, tick: 2200, start: 0.31 },
  { name: '2 Second', bpm: 128, tick: 3700, start: 0.12 },
  { name: '3 Third', bpm: 121, tick: 5700, start: 0.52 },
  { name: '4 Fourth', bpm: 126, tick: 8700, start: 0.2 }
]
const TICK_SEC = 0.004

function wav(path, samples) {
  const data = Buffer.alloc(samples.length * 2)
  samples.forEach((v, i) =>
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2)
  )
  const h = Buffer.alloc(44)
  h.write('RIFF', 0)
  h.writeUInt32LE(36 + data.length, 4)
  h.write('WAVEfmt ', 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(1, 22)
  h.writeUInt32LE(RATE, 24)
  h.writeUInt32LE(RATE * 2, 28)
  h.writeUInt16LE(2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36)
  h.writeUInt32LE(data.length, 40)
  writeFileSync(path, Buffer.concat([h, data]))
}

/** Kicks, and a tick on each one that is louder where a bar starts. */
function song({ bpm, tick, start }) {
  const out = new Array(RATE * SECONDS).fill(0)
  const beat = 60 / bpm
  for (let b = 0; start + b * beat < SECONDS - 0.2; b++) {
    const at = Math.round((start + b * beat) * RATE)
    for (let i = 0; i < RATE * 0.15; i++)
      out[at + i] += 0.5 * Math.exp(-i / (RATE * 0.04)) * Math.sin((2 * Math.PI * 60 * i) / RATE)
    const n = Math.round(RATE * TICK_SEC)
    for (let i = 0; i < n; i++)
      out[at + i] +=
        (b % 4 === 0 ? 0.3 : 0.12) *
        Math.sin((Math.PI * i) / n) *
        Math.sin((2 * Math.PI * tick * i) / RATE)
  }
  return out
}

/** The left channel of a 24-bit stereo recording. */
function readRecording(path) {
  const b = readFileSync(path)
  assert.equal(b.readUInt16LE(34), 24)
  const from = b.indexOf('data') + 8
  const out = new Float32Array(Math.floor((b.length - from) / 6))
  for (let i = 0; i < out.length; i++) out[i] = b.readIntLE(from + i * 6, 3) / 8388608
  return { samples: out, rate: b.readUInt32LE(24) }
}

/**
 * When each of a track's ticks is heard in the recording, and how loud. The window is smooth, so
 * the kicks and the other tracks' ticks do not leak in.
 */
function ticks({ samples, rate }, hz) {
  const n = Math.round(rate * TICK_SEC)
  const cos = new Float32Array(n)
  const sin = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const shape = (2 * Math.sin((Math.PI * (i + 0.5)) / n) ** 2) / n
    cos[i] = shape * Math.cos((2 * Math.PI * hz * i) / rate)
    sin[i] = shape * Math.sin((2 * Math.PI * hz * i) / rate)
  }
  const step = 8
  const loud = new Float32Array(Math.floor((samples.length - n) / step))
  for (let k = 0; k < loud.length; k++) {
    let re = 0
    let im = 0
    for (let i = 0; i < n; i++) {
      re += samples[k * step + i] * cos[i]
      im += samples[k * step + i] * sin[i]
    }
    loud[k] = Math.hypot(re, im)
  }
  const least = loud.reduce((a, b) => Math.max(a, b), 0) * 0.05
  const near = Math.round((rate * TICK_SEC) / step)
  const found = []
  for (let k = near; k < loud.length - near; k++) {
    if (loud[k] < least) continue
    let best = k
    for (let j = k; j < k + near; j++) if (loud[j] > loud[best]) best = j
    found.push({ at: (best * step) / rate, loud: loud[best] })
    k = best + Math.round((rate * 0.2) / step)
  }
  return found
}

/** Which of a track's first four ticks starts a bar: every fourth tick from it is the loud one. */
function barStart(list) {
  const sums = [0, 0, 0, 0]
  list.forEach((t, k) => (sums[k % 4] += t.loud))
  const [most, second] = [...sums].sort((a, b) => b - a)
  assert.ok(most > 1.5 * second, 'the bars could not be heard')
  return sums.indexOf(most)
}

const dir = mkdtempSync(join(tmpdir(), 'backspin-auto-mix-'))
const music = join(dir, 'Test music')
const sets = join(dir, 'Sets')
const shots = process.env.CHECK_SHOTS
const env = { ...process.env, DJ_NO_CONTROLLER: '1', DJ_FORCE_WEB_AUDIO: '1', DJ_RECORDINGS: sets }
delete env.ELECTRON_RUN_AS_NODE
delete env.ELECTRON_RENDERER_URL
let app
try {
  mkdirSync(music)
  mkdirSync(sets)
  for (const t of TRACKS) wav(join(music, t.name + '.wav'), song(t))
  app = await _electron.launch({
    executablePath: electron,
    args: ['.', '--mute-audio', '--user-data-dir=' + join(dir, 'profile')],
    env
  })
  const win = await app.firstWindow()
  win.setDefaultTimeout(20000)
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1150, 750)
  )
  await win.waitForSelector('.app')
  const shot = (name) => (shots ? win.screenshot({ path: join(shots, name + '.png') }) : null)
  await win.evaluate((path) => window.api.library.add([path]), music)
  await win
    .locator('.rows .row .bpm')
    .nth(TRACKS.length - 1)
    .waitFor()
  await win.locator('.rows .row').first().click()
  await win.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a')
  await win.keyboard.press('n')
  await shot('1-ready')
  const queued = await win.locator('.up-next li .queue-title').allInnerTexts()
  assert.deepEqual(
    queued.map((t) => t.split('\n')[0]),
    TRACKS.map((t) => t.name)
  )

  await win.getByRole('button', { name: 'Record the set' }).click()
  const button = win.getByRole('button', { name: /^Auto mix/ })
  await button.click()
  const played = []
  const said = new Set()
  const began = Date.now()
  let mixing = false
  for (;;) {
    const now = await win.evaluate(() => ({
      on: document.querySelector('.auto-mix')?.getAttribute('aria-pressed') === 'true',
      text: document.querySelector('.auto-mix-now')?.textContent ?? '',
      decks: ['a', 'b'].map((d) => ({
        playing: document.querySelector(`.strip-card.${d} .play[aria-label="Pause"]`) !== null,
        track: document.querySelector(`.strip-card.${d} .track`)?.textContent ?? ''
      }))
    }))
    now.decks.forEach(({ playing, track }, i) => {
      const t = TRACKS.find((x) => track.includes(x.name))
      const key = 'AB'[i] + ' ' + t?.name
      if (playing && t && !played.includes(key)) played.push(key)
    })
    said.add(now.text.replace(/\d+:\d+/, 'm:ss'))
    if (!mixing && now.text.startsWith('Mixing')) {
      mixing = true
      await win.waitForTimeout(4000)
      await shot('2-mixing')
    }
    if (played.length === 2 && !said.has('shot') && now.text.startsWith('Mix to')) {
      said.add('shot')
      await shot('3-next')
    }
    if (!now.on) break
    assert.ok(Date.now() - began < 240000, 'auto mix did not finish')
    await win.waitForTimeout(100)
  }
  console.log('Played:', played.join(', '))
  console.log('Said:', [...said].filter((s) => s && s !== 'shot').join(' | '))
  assert.deepEqual(
    played,
    TRACKS.map((t, i) => 'AB'[i % 2] + ' ' + t.name)
  )
  await win.getByRole('button', { name: 'Stop recording' }).click()
  await win.getByRole('button', { name: 'Stop recording' }).click()
  await win.getByRole('button', { name: 'Show recording' }).waitFor()
  assert.deepEqual(errors, [])

  const [file] = readdirSync(sets).filter((f) => f.endsWith('.wav'))
  if (shots) copyFileSync(join(sets, file), join(shots, 'set.wav'))
  const recording = readRecording(join(sets, file))
  const heard = TRACKS.map((t) => ticks(recording, t.tick))
  for (let i = 1; i < TRACKS.length; i++) {
    const [old, fresh] = [heard[i - 1], heard[i]]
    // Every beat from the first heard to the last must have been found, or the times mean nothing.
    fresh.slice(1).forEach((t, k) => {
      const beats = ((t.at - fresh[k].at) * TRACKS[i].bpm) / 60
      assert.ok(Math.abs(beats - 1) < 0.1, 'a tick was missed or made up')
    })
    const both = fresh.filter((t) => t.at <= old.at(-1).at + 0.01)
    const apart = both.map((t) => {
      const near = old.reduce((a, b) => (Math.abs(b.at - t.at) < Math.abs(a.at - t.at) ? b : a))
      return { ms: (near.at - t.at) * 1000, near }
    })
    const worst = Math.max(...apart.map((a) => Math.abs(a.ms)))
    const agree = both.filter(
      (t, k) =>
        (k - barStart(fresh)) % 4 === 0 && (old.indexOf(apart[k].near) - barStart(old)) % 4 === 0
    ).length
    const bars = both.filter((_, k) => (k - barStart(fresh)) % 4 === 0).length
    console.log(
      `${TRACKS[i - 1].name} to ${TRACKS[i].name}: ${both.length} beats together, ` +
        `${worst.toFixed(1)} ms apart at most, ${agree} of ${bars} bar starts together`
    )
    assert.ok(both.length >= 8, 'the tracks were not blended')
    assert.ok(worst < 12, 'the beats were not together')
    assert.ok(bars >= 2 && agree === bars, 'the bars were not together')
  }
  console.log('Auto mix passed')
} finally {
  await app?.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
}
