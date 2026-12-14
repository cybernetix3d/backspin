// Writes a WAV test tone for the developer self-test.
// Usage: node scripts/make-test-tone.mjs <out.wav> [seconds]
import { writeFileSync } from 'node:fs'

const out = process.argv[2]
const seconds = Number(process.argv[3] ?? 10)
// A third argument of 0 writes digital silence (for long unattended tests).
const level = Number(process.argv[4] ?? 1)
if (!out) {
  console.error('Usage: node scripts/make-test-tone.mjs <out.wav> [seconds]')
  process.exit(1)
}
const rate = 44100
const frames = Math.round(rate * seconds)
const data = Buffer.alloc(frames * 4)
for (let i = 0; i < frames; i++) {
  // Quiet tone with a tick twice a second, so position is audible too.
  const tick = i % (rate / 2) < 400 ? 0.08 : 0
  const v = Math.round((Math.sin((2 * Math.PI * 220 * i) / rate) * 0.05 + tick * Math.sin(i * 0.5)) * 32767)
  data.writeInt16LE(Math.round(v * level), i * 4)
  data.writeInt16LE(Math.round(v * level), i * 4 + 2)
}
const header = Buffer.alloc(44)
header.write('RIFF', 0)
header.writeUInt32LE(36 + data.length, 4)
header.write('WAVEfmt ', 8)
header.writeUInt32LE(16, 16)
header.writeUInt16LE(1, 20)
header.writeUInt16LE(2, 22)
header.writeUInt32LE(rate, 24)
header.writeUInt32LE(rate * 4, 28)
header.writeUInt16LE(4, 32)
header.writeUInt16LE(16, 34)
header.write('data', 36)
header.writeUInt32LE(data.length, 40)
writeFileSync(out, Buffer.concat([header, data]))
console.log('wrote ' + out)
