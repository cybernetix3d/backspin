/** Stereo frames in each piece handed over: about a third of a second. */
export const TAP_FRAMES = 16384

/** Collects the master mix, left and right interleaved, and hands it over in pieces. */
export class MasterTap {
  private buf = new Float32Array(TAP_FRAMES * 2)
  private used = 0

  constructor(private readonly onPiece: (samples: Float32Array) => void) {}

  push(l: Float32Array, r: Float32Array): void {
    for (let i = 0; i < l.length; i++) {
      this.buf[this.used++] = l[i]
      this.buf[this.used++] = r[i]
      if (this.used === this.buf.length) {
        const full = this.buf
        // The old buffer is given away, not copied, so the sound is never held up.
        this.buf = new Float32Array(TAP_FRAMES * 2)
        this.used = 0
        this.onPiece(full)
      }
    }
  }

  /** What has been collected since the last piece. */
  rest(): Float32Array {
    return this.buf.slice(0, this.used)
  }
}
