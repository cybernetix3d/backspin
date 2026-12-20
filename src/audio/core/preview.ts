import type { EngineCommand } from '../../shared/types'
import { DeckBuild } from './build'
import { CEILING } from './dsp'

type Preview = Extract<EngineCommand, { type: 'preview' }>
const FADE_SEC = 0.003
const LEVEL = 0.5

/** One private editor voice. Added after the recorder, only to the requested pair. */
export class EditorPreview {
  private readonly fx: DeckBuild
  private current: Preview | null = null
  private pending: Preview | null = null
  private release = 0
  private frame = 0
  private l = new Float32Array(0)
  private r = new Float32Array(0)

  constructor(private rate: number) {
    this.fx = new DeckBuild(rate)
  }

  setRate(rate: number): void {
    this.frame = Math.round((this.frame * rate) / this.rate)
    this.rate = rate
    this.fx.setRate(rate)
  }

  play(cmd: Preview | null): void {
    if (cmd) {
      if (typeof cmd.headphones !== 'boolean') return
      const { channels, sampleRate, build } = cmd
      if (!channels?.[0]?.length || channels[1]?.length === 0) return
      if (!(sampleRate > 0 && Number.isFinite(sampleRate))) return
      if (build) {
        const drop = (build.recipe?.bars * 240) / build.bpm
        if (!build.recipe?.lanes || !(drop > 0 && Number.isFinite(drop) && build.bpm > 0)) return
      }
    }
    // Replace a playing clip only after its short fade. A second stop cancels a pending play.
    if (this.current && this.frame > 0) {
      this.pending = cmd
      if (!this.release) this.release = 1
    } else this.start(cmd)
  }

  private start(cmd: Preview | null): void {
    this.current = cmd
    this.pending = null
    this.frame = 0
    this.release = 0
    if (cmd?.build) {
      const { recipe, bpm } = cmd.build
      this.fx.preview({
        recipe,
        startSec: 0,
        dropSec: (recipe.bars * 240) / bpm,
        grid: { firstBeatSec: 0, bpm }
      })
    }
  }

  render(out: Float32Array[]): void {
    if (!this.current) return
    const n = out[0].length
    if (this.l.length !== n) {
      this.l = new Float32Array(n)
      this.r = new Float32Array(n)
    }
    let offset = 0
    while (this.current && offset < n) {
      const cmd = this.current
      const { channels, sampleRate, build, headphones } = cmd
      const left = channels[0]
      const right = channels[1] ?? left
      const len = Math.min(left.length, right.length)
      const ratio = sampleRate / this.rate
      const duration = build ? ((build.recipe.bars * 4 + 1) * 60) / build.bpm : len / sampleRate
      const end = Math.max(1, Math.round(duration * this.rate))
      const count = Math.min(n - offset, Math.max(0, end - this.frame))
      const edge = Math.min(FADE_SEC * sampleRate, len / 2)
      for (let i = 0; i < count; i++) {
        const pos = ((this.frame + i) * ratio) % len
        const a = Math.floor(pos)
        const b = Math.min(a + 1, len - 1)
        const f = pos - a
        const gain = Math.min(1, (pos + 1) / edge, (len - pos) / edge)
        this.l[i] = (left[a] + (left[b] - left[a]) * f) * gain
        this.r[i] = (right[a] + (right[b] - right[a]) * f) * gain
      }
      if (build) {
        // Split only at the cycle boundary, so no timing drift when the drop is off-block.
        this.fx.run(
          count === n ? this.l : this.l.subarray(0, count),
          count === n ? this.r : this.r.subarray(0, count),
          this.frame / this.rate,
          (this.frame + count) / this.rate
        )
      }
      const l = out[headphones ? 2 : 0]
      const r = out[headphones ? 3 : 1]
      const step = 1 / (FADE_SEC * this.rate)
      const stopping = this.release > 0
      for (let i = 0; i < count; i++) {
        if (stopping) this.release = Math.max(0, this.release - step)
        if (!l || !r) continue
        // A build's dry beat can end anywhere in the source, away from its own fade.
        const tail = build ? Math.min(1, (end - this.frame - i) * step) : 1
        const gain = LEVEL * tail * (stopping ? this.release : 1)
        l[offset + i] = add(l[offset + i], this.l[i] * gain)
        r[offset + i] = add(r[offset + i], this.r[i] * gain)
      }
      offset += count
      this.frame += count
      if (stopping && (!this.release || this.frame >= end)) this.start(this.pending)
      else if (this.frame >= end) this.start(cmd.loop ? cmd : null)
    }
  }
}

function add(output: number, sample: number): number {
  if (!Number.isFinite(sample)) return output
  return Math.max(-CEILING, Math.min(CEILING, output + sample))
}
