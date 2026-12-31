// Short tips, shown one at a time in the corner of the library while nothing is playing, and
// listed in the help guide. Keep them true to what the app does.
import type { HelpPlace } from './helpOpen'
import { keyFor } from './keys'

/** What the DJ is in the middle of, which decides the tips that make sense. */
export type Moment = 'empty' | 'library' | 'loaded' | 'both'

export interface Tip {
  id: string
  moment: Moment
  text: string
  /** The keys that do it, if there are any. */
  keys?: string
  /** Only with the FLX4 plugged in, or only without it. */
  only?: 'controller' | 'laptop'
  /** Where the guide says more. */
  help: HelpPlace
}

const both = (action: 'play' | 'sync'): string =>
  `${keyFor(0, action)} on A and ${keyFor(1, action)} on B`

export const TIPS: readonly Tip[] = [
  {
    id: 'add-music',
    moment: 'empty',
    text: 'Drop a music folder on the library to add it. Your files stay where they are.',
    help: { topic: 'library', section: 'Add and find music' }
  },
  {
    id: 'rekordbox',
    moment: 'empty',
    text: 'Coming from rekordbox? Its tab on the left brings in your playlists, cues and beat grids.',
    help: { topic: 'library', section: 'Import from rekordbox' }
  },
  {
    id: 'load',
    moment: 'library',
    text: 'Double-click a track to load it on a free deck, or drag it onto the deck you want.',
    keys: 'Enter',
    help: { topic: 'start', section: 'Play your first track' }
  },
  {
    id: 'flx4-browse',
    moment: 'library',
    only: 'controller',
    text: 'Turn the browse knob to pick a track and press LOAD. Press the knob for the Browse view.',
    help: { topic: 'flx4', section: 'Browse and load' }
  },
  {
    id: 'views',
    moment: 'library',
    text: 'Need more room for tracks? The Browse view shrinks each deck to one line.',
    keys: 'Ctrl or Cmd + 2',
    help: { topic: 'views', section: 'The four views' }
  },
  {
    id: 'track-menu',
    moment: 'library',
    text: 'Right-click a track to rate it, colour it, fix its BPM or cut a sample from it.',
    keys: 'Shift + F10',
    help: { topic: 'library', section: 'Right-click a track' }
  },
  {
    id: 'up-next',
    moment: 'library',
    text: 'Select a few tracks and add them to Up next to line up your set.',
    keys: 'N',
    help: { topic: 'library', section: 'Up next and continuous play' }
  },
  {
    id: 'auto-mix',
    moment: 'library',
    text: 'Want the set to run itself? Press Auto mix in Up next to beat match and blend the list.',
    help: { topic: 'library', section: 'Auto mix' }
  },
  {
    id: 'library-size',
    moment: 'library',
    text: 'Drag the bar above the library to make it bigger or smaller. Each view remembers its size.',
    help: { topic: 'views', section: 'Change the layout' }
  },
  {
    id: 'deck-keys',
    moment: 'loaded',
    only: 'laptop',
    text: 'No controller? Play from the keyboard. Deck A is on the left, deck B on the right.',
    keys: both('play'),
    help: { topic: 'keyboard', section: 'Deck keys' }
  },
  {
    id: 'hot-cues',
    moment: 'loaded',
    text: 'Press an empty hot cue pad to mark a place. Press it again to jump back there.',
    help: { topic: 'pads', section: 'Hot cues' }
  },
  {
    id: 'mix-cues',
    moment: 'loaded',
    text: 'Open Cues on a deck for suggested places to mix in and out.',
    help: { topic: 'library', section: 'Auto cues and track prep' }
  },
  {
    id: 'beat-grid',
    moment: 'loaded',
    text: 'Lines not on the kicks? Move them with the Beat grid keys. It is kept for that track.',
    help: { topic: 'sync', section: 'Shift the beat grid' }
  },
  {
    id: 'zoom',
    moment: 'loaded',
    text: 'Use the mouse wheel over a waveform to zoom both decks.',
    help: { topic: 'views', section: 'Read the waveform' }
  },
  {
    id: 'key-match',
    moment: 'loaded',
    text: 'Looking for the next track? Keys filled with colour in the library mix well with this deck.',
    help: { topic: 'library', section: 'Add and find music' }
  },
  {
    id: 'sync',
    moment: 'both',
    text: 'Press Sync on the deck you are bringing in. It matches the tempo and lines up the beats.',
    keys: both('sync'),
    help: { topic: 'sync', section: 'Beat Sync and Master' }
  },
  {
    id: 'flx4-shift',
    moment: 'both',
    only: 'controller',
    text: 'Hold SHIFT and press a pad mode key for its second set of pads.',
    help: { topic: 'pads', section: 'Pad modes' }
  },
  {
    id: 'builds',
    moment: 'both',
    text: 'SHIFT and PAD FX turn the pads into build-ups. Press one and it cuts on the next drop.',
    help: { topic: 'pads', section: 'Build up to a drop' }
  },
  {
    id: 'pad-editor',
    moment: 'both',
    text: 'Make your own samples and build-ups in the Pad editor, in the top bar.',
    help: { topic: 'pad-editor', section: 'Cut a sample' }
  }
]

const SEEN_KEY = 'tips-seen'
const OFF_KEY = 'tips-off'

function readSeen(saved: string | null): Set<string> {
  try {
    const ids: unknown = JSON.parse(saved ?? '[]')
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

/** Which tips have been read, and whether tips are on. Kept between sessions. */
export class TipStore {
  on: boolean
  private seen: Set<string>
  /** Moments that have had their tip since the app started, so one is never followed by another. */
  private readonly done = new Set<Moment>()
  private version = 0
  private readonly listeners = new Set<() => void>()

  constructor(private readonly store: Pick<Storage, 'getItem' | 'setItem'>) {
    this.on = store.getItem(OFF_KEY) !== 'yes'
    this.seen = readSeen(store.getItem(SEEN_KEY))
  }

  /** The tip for this moment, or null when there is nothing new to say. */
  pick(moment: Moment, controller: boolean): Tip | null {
    if (!this.on || this.done.has(moment)) return null
    return (
      TIPS.find(
        (t) =>
          t.moment === moment &&
          !this.seen.has(t.id) &&
          (t.only === undefined || (t.only === 'controller') === controller)
      ) ?? null
    )
  }

  /** Read, and show the next one for the same moment. */
  next(tip: Tip): void {
    this.seen.add(tip.id)
    this.store.setItem(SEEN_KEY, JSON.stringify([...this.seen]))
    this.changed()
  }

  /** Read, and no more for this moment until the app is next opened. */
  close(tip: Tip): void {
    this.done.add(tip.moment)
    this.next(tip)
  }

  /** Turning tips on starts them again from the first. */
  turn(on: boolean): void {
    this.on = on
    this.store.setItem(OFF_KEY, on ? 'no' : 'yes')
    if (on) {
      this.seen = new Set()
      this.done.clear()
      this.store.setItem(SEEN_KEY, '[]')
    }
    this.changed()
  }

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
  getVersion = (): number => this.version

  private changed(): void {
    this.version++
    for (const cb of this.listeners) cb()
  }
}

export const tipStore = new TipStore(
  typeof localStorage === 'undefined' ? { getItem: () => null, setItem: () => {} } : localStorage
)
