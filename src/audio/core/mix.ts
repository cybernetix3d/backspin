import type { DeckTransport } from './transport'

let scratchL = new Float32Array(128)
let scratchR = new Float32Array(128)

/**
 * Mixes both decks into the output channels.
 * Phase 1: both decks summed to master (channels 0-1); on a 4-channel card the
 * headphones (channels 2-3) get the same sum. The real mixer replaces this in Phase 2.
 * Allocates only if the block size changes, which it does not while running.
 */
export function mixBlock(decks: [DeckTransport, DeckTransport], out: Float32Array[]): void {
  const n = out[0].length
  if (scratchL.length !== n) {
    scratchL = new Float32Array(n)
    scratchR = new Float32Array(n)
  }
  const l = out[0]
  const r = out.length > 1 ? out[1] : out[0]
  decks[0].process(l, r)
  decks[1].process(scratchL, scratchR)
  for (let i = 0; i < n; i++) {
    l[i] += scratchL[i]
    if (r !== l) r[i] += scratchR[i]
  }
  if (out.length >= 4) {
    out[2].set(l)
    out[3].set(r)
  }
}
