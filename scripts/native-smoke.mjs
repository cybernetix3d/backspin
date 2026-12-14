// Hardware smoke test for the native output. Plays SILENCE through the device
// for a few seconds, feeding it the way the engine will, and reports dropouts.
// Usage: node scripts/native-smoke.mjs [nameContains] [ringFrames] [seconds]
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const native = require(join(root, 'native', 'dj-audio.node'))

const name = process.argv[2] || 'FLX4'
const ringFrames = Number(process.argv[3] || 288)
const seconds = Number(process.argv[4] || 5)
const BLOCK = 128

console.log('outputs:', native.listOutputs().join(' | '))
const info = native.openOutput({ nameContains: name, sampleRate: 48000, ringFrames })
console.log('opened:', JSON.stringify(info))
console.log('boosted thread:', native.boostThread())

const block = new Float32Array(BLOCK * 4) // silence
const end = Date.now() + seconds * 1000
let blocks = 0
const started = Date.now()
let lastReport = started
let lastFrames = 0
let timeouts = 0
let worstMs = 0
let last = performance.now()
while (Date.now() < end) {
  const free = native.waitForSpace(BLOCK, 100)
  if (free === -2) {
    console.log('device lost')
    break
  }
  if (free === -1) {
    timeouts++
    continue
  }
  native.write(block)
  blocks++
  if (Date.now() - lastReport >= 10000) {
    const s = native.stats()
    const secs = (Date.now() - started) / 1000
    console.log(`t=${secs.toFixed(0)}s framesOut/s=${Math.round((s.framesOut - lastFrames) / ((Date.now() - lastReport) / 1000))} shortWrites=${s.shortWrites} lateWakes=${s.lateWakes} underruns=${s.underruns}`)
    lastFrames = s.framesOut
    lastReport = Date.now()
  }
  const now = performance.now()
  if (blocks > 20) worstMs = Math.max(worstMs, now - last)
  last = now
}
const stats = native.stats()
native.closeOutput()
const expected = (seconds * info.sampleRate) / BLOCK
console.log(
  JSON.stringify({
    blocksWritten: blocks,
    blocksExpected: Math.round(expected),
    timeouts,
    worstGapMs: +worstMs.toFixed(2),
    underruns: stats.underruns,
    latencyMs: +info.latencyMs.toFixed(2)
  })
)
