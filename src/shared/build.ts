/** The four kinds of build-up that run into a drop. */
export type BuildKind = 'build' | 'riser' | 'roll' | 'wash'

/**
 * One thing a build-up changes over time. `highpass` is 0..1 (20 Hz to 2 kHz, log scale);
 * `echoBeats` and `roll` are in beats, with `roll` 0 meaning off; the rest are levels 0..1.
 */
export type LaneName =
  'highpass' | 'echo' | 'echoBeats' | 'reverb' | 'noise' | 'noisePitch' | 'roll'

/** Points sorted by `at`: 0 is where the build starts, 1 is the drop. */
export type Lane = readonly (readonly [at: number, value: number])[]

export interface BuildRecipe {
  kind: BuildKind
  /** Optional pad label. Unnamed recipes use the effect kind. */
  name?: string
  /** How long the build runs before the drop. */
  bars: number
  lanes: Partial<Record<LaneName, Lane>>
}

const recipe = (kind: BuildKind, bars: number): BuildRecipe => {
  switch (kind) {
    case 'build':
      return {
        kind,
        bars,
        lanes: {
          highpass: [
            [0, 0],
            [0.75, 0.35],
            [1, 0.6]
          ],
          echo: [
            [0, 0],
            [1, 0.7]
          ],
          echoBeats: [
            [0, 1],
            [0.5, 0.5],
            [0.75, 0.25]
          ],
          reverb: [
            [0, 0],
            [1, 0.6]
          ]
        }
      }
    case 'riser':
      return {
        kind,
        bars,
        lanes: {
          noise: [
            [0, 0],
            [1, 0.5]
          ],
          noisePitch: [
            [0, 0],
            [1, 1]
          ],
          highpass: [
            [0, 0],
            [1, 0.45]
          ]
        }
      }
    case 'roll':
      return {
        kind,
        bars,
        lanes: {
          roll: [
            [0, 1],
            [0.5, 0.5],
            [0.75, 0.25],
            [0.875, 0.125]
          ],
          highpass: [
            [0, 0],
            [1, 0.3]
          ]
        }
      }
    case 'wash':
      return {
        kind,
        bars,
        lanes: {
          reverb: [
            [0, 0],
            [1, 0.8]
          ],
          highpass: [
            [0, 0],
            [1, 0.5]
          ]
        }
      }
  }
}

const KINDS: readonly BuildKind[] = ['build', 'riser', 'roll', 'wash']

/** The eight build pads: the top row runs 8 bars, the bottom row the same four at 16. */
export const BUILD_PADS: readonly BuildRecipe[] = [8, 16].flatMap((bars) =>
  KINDS.map((kind) => recipe(kind, bars))
)

/** Lanes that jump from point to point (holding the last one passed) instead of sliding. */
export const STEPPED: ReadonlySet<LaneName> = new Set<LaneName>(['echoBeats', 'roll'])

/** A lane's value `progress` of the way through the build (0 = start, 1 = drop). */
export function laneAt(name: LaneName, lane: Lane | undefined, progress: number): number {
  if (!lane || lane.length === 0 || progress < 0) return 0
  const last = lane[lane.length - 1]
  if (progress >= last[0]) return last[1]
  if (progress <= lane[0][0]) return lane[0][1]
  let i = 1
  while (lane[i][0] <= progress) i++
  const [at0, v0] = lane[i - 1]
  const [at1, v1] = lane[i]
  if (STEPPED.has(name)) return v0
  return v0 + ((v1 - v0) * (progress - at0)) / (at1 - at0)
}
