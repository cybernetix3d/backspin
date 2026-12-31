// Everything behind the screen: the sound engine, the controller, and what is
// loaded on each deck. One of these exists for the life of the window.
import { KEYS, type KeyAction } from './keys'
import { savedOutput } from './outputChoice'
import { decodeTrack } from '../../audio/decode'
import { autoGainFor } from '../../audio/loudness'
import { trackLoudness } from './loudnessStore'
import { SamplerSlots } from './sampler'
import { programKey, readProgram, type StudioSource } from './studioModel'
import { Engine } from '../../audio/engine'
import { shiftGrid, type BeatGrid } from '../../audio/beatgrid'
import type { Bands } from '../../audio/bands'
import { findDrops } from '../../audio/drops'
import PeaksWorker from '../../audio/peaks.worker?worker'
import type { PeaksReply, PeaksRequest } from '../../audio/peaks.worker'
import { Bindings } from '../../controller/bindings'
import { Flx4Decoder } from '../../controller/flx4'
import { MidiLink } from '../../controller/midi'
import { MixerState } from '../../controller/mixer'
import { PADS, Performance, type HotCues } from '../../controller/performance'
import type { DeckId, HotCue, MemoryCue, OutputInfo } from '../../shared/types'
import { Recorder } from './recorder'
import { Browse } from './browse'
import { Layout } from './layout'
import { savedDrops, saveDrops } from './dropStore'
import { memoryFromRekordbox, savedMemoryCues, saveMemoryCues } from './memoryStore'
import { LibraryStore } from './library'
import { hearing, PlayedCounter } from './played'
import { withOwnGrid } from './tempo'
import { mixCues, mixPoints, mergeMixCues, matchesOldMixCues } from '../../audio/mixCues'
import type { MixTrack } from '../../audio/mixPlan'
import type { OwnGrid, RekordboxCues } from '../../shared/library'
import { AutoMix } from './autoMix'
import { PlayQueue } from './playQueue'

const CONTROLLER_NAME = 'FLX4'
const ZOOM_SAMPLES_PER_BUCKET = 256
const OVERVIEW_POINTS = 2400
const NOTICE_MS = 4500
const MIXER_KEY = 'mixer-positions'
const AUTO_GAIN_KEY = 'auto-gain'
const MIXER_SAVE_MS = 500
const HOT_CUES_KEY = 'hot-cues:'
/** How far the beat grid was moved by hand for a file, in beats, within one 16-beat phrase. */
const GRID_SHIFT_KEY = 'grid-shift:'

export function savedGridShift(path: string): number {
  const beats = Number(localStorage.getItem(GRID_SHIFT_KEY + path))
  return Number.isFinite(beats) ? beats : 0
}

/** Drops a hand move of the grid, as when the library works the grid out again. */
export function forgetGridShift(path: string): void {
  localStorage.removeItem(GRID_SHIFT_KEY + path)
}

const NO_HOT_CUES: HotCues = Array<null>(PADS).fill(null)

/**
 * Hot cues set or changed in Backspin, or null if there are none for this file. They win
 * over rekordbox's. Older saves hold only the times.
 */
function savedHotCues(path: string): HotCues | null {
  const text = localStorage.getItem(HOT_CUES_KEY + path)
  if (text === null) return null
  try {
    const saved: unknown = JSON.parse(text)
    if (!Array.isArray(saved)) return null
    return NO_HOT_CUES.map((_, i): HotCue | null => {
      const c: unknown = saved[i]
      if (typeof c === 'number') return c >= 0 ? { sec: c, color: null, name: '' } : null
      if (typeof c !== 'object' || c === null) return null
      const { sec, color, name } = c as Partial<HotCue>
      if (typeof sec !== 'number' || !(sec >= 0)) return null
      return {
        sec,
        color: typeof color === 'string' ? color : null,
        name: typeof name === 'string' ? name : ''
      }
    })
  } catch {
    return null
  }
}

export const NOTICES = {
  unreadable: 'Could not read this file',
  tooLong: 'Tracks longer than 30 minutes are not supported yet',
  playing: 'Deck is playing, stop it to load',
  nothingChosen: 'Choose a track in the library first',
  noDrop: 'No drop ahead',
  noBeat: 'No steady beat found, so this track cannot sync',
  otherEmpty: 'Load the other deck first, then sync',
  otherNoBeat: 'The other track has no steady beat to sync to',
  controllerLost: 'Controller disconnected',
  noSound: 'No sound output found'
} as const

export interface DeckTrack {
  path: string
  /** Null when no steady beat was found. */
  grid: BeatGrid | null
  /** The grid was moved by hand from the one found or imported. */
  gridShifted: boolean
  /** At normal speed. Null when there is no clear key. */
  key: number | null
  name: string
  kind: string
  durationSec: number
  sampleRate: number
  zoom: Bands
  overview: Bands
}

export interface DeckView {
  track: DeckTrack | null
  loading: boolean
  notice: string | null
}

export interface View {
  decks: [DeckView, DeckView]
  controllerConnected: boolean
  /** True once a controller has been seen, so its absence is worth a warning. */
  controllerSeen: boolean
  output: OutputInfo | null
  /** False until the engine has first reported in. */
  outputKnown: boolean
  /** Times the sound has dropped out on the current output. */
  dropouts: number
}

/** Where the drops are in a track, found again from its waveform and the grid it has now. */
function dropsIn(
  zoom: Bands,
  sampleRate: number,
  durationSec: number,
  grid: BeatGrid | null
): number[] {
  return grid === null
    ? []
    : findDrops(zoom.low, zoom.samplesPerBucket / sampleRate, grid, durationSec)
}

function splitName(path: string): { name: string; kind: string } {
  const file = path.split(/[\\/]/).pop() ?? path
  const dot = file.lastIndexOf('.')
  return dot > 0
    ? { name: file.slice(0, dot), kind: file.slice(dot + 1).toUpperCase() }
    : { name: file, kind: '' }
}

interface Prepared {
  peaks: PeaksReply
  sampleRate: number
  durationSec: number
  loudness: number | null
  rb: RekordboxCues | null
  own: OwnGrid | null
}

function trackGrid(
  path: string,
  own: OwnGrid | null,
  rb: RekordboxCues | null,
  measured: BeatGrid | null
): BeatGrid | null {
  const found = withOwnGrid(
    own,
    rb !== null && rb.bpm !== null && rb.firstBeatSec !== null
      ? { bpm: rb.bpm, firstBeatSec: rb.firstBeatSec, firstBarSec: rb.firstBarSec ?? undefined }
      : measured
  )
  const shift = savedGridShift(path)
  return found === null || shift === 0 ? found : shiftGrid(found, shift)
}

export class Session {
  view: View = {
    decks: [
      { track: null, loading: false, notice: null },
      { track: null, loading: false, notice: null }
    ],
    controllerConnected: false,
    controllerSeen: false,
    output: null,
    outputKnown: false,
    dropouts: 0
  }

  /** Where the hardware mixer's controls are. Read this from animation frames. */
  readonly mixer = new MixerState(localStorage.getItem(MIXER_KEY))

  /** Sync, hot cues, loops and effects. */
  readonly perf: Performance

  /** Which panels are showing. */
  readonly layout = new Layout()
  readonly browse = new Browse()
  readonly recorder: Recorder
  /** What is in the sampler's 8 slots. */
  readonly sampler: SamplerSlots
  readonly library = new LibraryStore(() => this.view.decks.some((d) => d.loading))
  readonly queue = new PlayQueue<Prepared>(
    {
      prepare: (path) => this.prepare(path),
      available: (deck) => this.deckFree(deck),
      start: (deck, path, prepared) => this.install(deck, path, prepared, true)
    },
    localStorage
  )
  /** Plays the queue across both decks, beat matched. */
  readonly autoMix: AutoMix<Prepared>

  private readonly listeners = new Set<() => void>()
  private readonly loadToken = [0, 0]
  private readonly previous: (DeckTrack | null)[] = [null, null]
  private readonly queuedLoad = [false, false]
  /** The hot cues that went with `previous`, to put back if the load is refused. */
  private readonly previousCues: HotCues[] = [NO_HOT_CUES, NO_HOT_CUES]
  private readonly previousMemory: (readonly MemoryCue[])[] = [[], []]
  /** Each deck's track loudness in dB, for auto gain, and the one before a load. */
  private readonly loudness: (number | null)[] = [null, null]
  private readonly previousLoudness: (number | null)[] = [null, null]
  /** Auto gain: bring every track to the same loudness. Remembered between sessions. */
  autoGain = localStorage.getItem(AUTO_GAIN_KEY) !== 'off'
  private readonly noticeTimer: (ReturnType<typeof setTimeout> | null)[] = [null, null]
  private readonly peaksWorker = new PeaksWorker()
  private readonly peaksWaiting = new Map<
    number,
    { resolve: (r: PeaksReply) => void; reject: (e: Error) => void }
  >()
  private peaksId = 0

  private constructor(readonly engine: Engine) {
    this.recorder = new Recorder(engine)
    this.sampler = new SamplerSlots(engine)
    this.perf = new Performance((cmd) => engine.send(cmd), this.mixer)
    this.autoMix = new AutoMix(
      {
        prepare: (path) => this.prepare(path),
        available: (deck) => this.deckFree(deck),
        install: (deck, path, prepared) => this.install(deck, path, prepared, false),
        track: (deck) => this.mixTrack(deck)
      },
      this.queue,
      this.perf,
      this.mixer,
      (cmd) => engine.send(cmd)
    )
    const { builds } = this.perf
    builds.recipes.forEach((_, pad) => {
      const saved = localStorage.getItem(programKey(pad))
      if (saved) builds.setRecipe(pad, readProgram(saved, pad))
    })
    // Quantize as it was left (QuantizeButton saves it).
    this.perf.quantize = localStorage.getItem('quantize') !== 'off'
    this.library.onAnalyseCues = async (path, bands, rate, duration, measured, updateOld) => {
      const [rb, own] = await Promise.all([
        window.api.library.rekordboxCues(path),
        window.api.library.ownGrid(path)
      ])
      const grid = trackGrid(path, own, rb, measured)
      const existing = savedHotCues(path) ?? rb?.hotCues ?? NO_HOT_CUES
      const proposed = mixCues(bands, rate, duration, grid)
      const replace =
        updateOld &&
        proposed.length === 4 &&
        !rb?.hotCues.slice(0, 4).some(Boolean) &&
        matchesOldMixCues(existing, bands, rate, duration, grid)
      const cues = replace ? [...proposed, ...existing.slice(4)] : mergeMixCues(existing, proposed)
      if (cues.some((cue, i) => cue !== existing[i])) this.saveCues(path, cues)
    }
    this.perf.onHotCues = (deck, cues): void => {
      const path = this.view.decks[deck].track?.path
      if (path !== undefined) this.saveCues(path, cues)
    }
    this.perf.onMemoryCues = (deck, cues): void => {
      const path = this.view.decks[deck].track?.path
      if (path !== undefined) {
        saveMemoryCues(localStorage, path, cues)
        const other = deck === 0 ? 1 : 0
        if (this.view.decks[other].track?.path === path) this.perf.setMemoryCues(other, cues)
      }
    }
    this.perf.onGridShifted = (deck, grid, beats): void => {
      const track = this.view.decks[deck].track
      if (track === null) return
      const total = (((savedGridShift(track.path) + beats) % 16) + 16) % 16
      if (total === 0) localStorage.removeItem(GRID_SHIFT_KEY + track.path)
      else localStorage.setItem(GRID_SHIFT_KEY + track.path, String(total))
      this.patchDeck(deck, { track: { ...track, grid, gridShifted: total !== 0 } })
      this.perf.builds.setFound(
        deck,
        grid,
        dropsIn(track.zoom, track.sampleRate, track.durationSec, grid)
      )
    }
    this.perf.builds.onSaved = (deck, saved): void => {
      const path = this.view.decks[deck].track?.path
      if (path !== undefined) saveDrops(localStorage, path, saved)
    }
    this.perf.builds.onNoDrop = (deck): void => this.notify(deck, NOTICES.noDrop)
    this.perf.onSyncProblem = (deck, why): void =>
      this.notify(
        deck,
        {
          'no-beat': NOTICES.noBeat,
          'other-empty': NOTICES.otherEmpty,
          'other-no-beat': NOTICES.otherNoBeat
        }[why]
      )
    this.peaksWorker.onmessage = (ev: MessageEvent<PeaksReply>): void => {
      const done = this.peaksWaiting.get(ev.data.id)
      this.peaksWaiting.delete(ev.data.id)
      done?.resolve(ev.data)
    }
    // If the worker fails, every load waiting on it fails too, rather than hanging.
    const failAll = (): void => {
      for (const w of this.peaksWaiting.values()) w.reject(new Error('waveform worker failed'))
      this.peaksWaiting.clear()
    }
    this.peaksWorker.onerror = failAll
    this.peaksWorker.onmessageerror = failAll
  }

  static async start(): Promise<Session> {
    const controllerName = (await window.api.ignoreController()) ? 'none' : CONTROLLER_NAME
    const engine = await Engine.create({
      nativeAddon: await window.api.nativeAddonPath(),
      controllerName,
      webLatency: parseLatency(await window.api.webLatency()),
      chosenOutput: savedOutput()
    })
    const session = new Session(engine)
    await session.library.start()
    // Tracks heard through the master for half their length are marked as played.
    const played = new PlayedCounter((path) => session.library.markPlayed(path))
    engine.subscribe((s) =>
      played.update(
        hearing(
          s,
          session.mixer.positions,
          session.view.decks.map((d) => d.track?.path ?? null)
        )
      )
    )
    engine.onOutput((info) => session.patch({ output: info, outputKnown: true }))
    engine.onDropouts((count) => session.patch({ dropouts: count }))
    engine.onLoadRefused((deck) => {
      // The deck started playing while the file was being read.
      const refused = session.view.decks[deck].track
      if (session.queuedLoad[deck] && refused) session.queue.add([refused.path], true)
      const track = session.previous[deck]
      session.patchDeck(deck, { track })
      session.perf.trackLoaded(deck, track?.grid ?? null, session.previousCues[deck])
      session.perf.setMemoryCues(deck, session.previousMemory[deck])
      session.loudness[deck] = session.previousLoudness[deck]
      session.sendAutoGain(deck)
      // The build pads go back to that track's drops and marks too.
      session.perf.builds.setTrack(
        deck,
        track?.grid ?? null,
        track === null ? [] : dropsIn(track.zoom, track.sampleRate, track.durationSec, track.grid),
        track === null ? { marks: [], rejected: [] } : savedDrops(localStorage, track.path)
      )
      session.notify(deck, NOTICES.playing)
    })
    await session.connectController(controllerName)
    engine.subscribe((state) => session.queue.update(state))
    engine.subscribe((state) => session.autoMix.update(state))
    session.listenToKeyboard()
    return session
  }

  private async connectController(name: string): Promise<void> {
    let saving: ReturnType<typeof setTimeout> | null = null
    this.mixer.onChange = (positions): void => {
      this.engine.send({ type: 'mixer', positions })
      this.perf.mixerChanged()
      saving ??= setTimeout(() => {
        saving = null
        localStorage.setItem(MIXER_KEY, this.mixer.save())
      }, MIXER_SAVE_MS)
    }
    const bindings = new Bindings(
      (cmd) => this.engine.send(cmd),
      (bytes) => link?.send(bytes),
      this.mixer,
      this.perf
    )
    bindings.onLoadRequest = (deck): void => this.loadChosen(deck)
    bindings.onBrowse = (steps): void => {
      this.library.move(steps)
      // The browse box shows the chosen track when there is no list on screen to show it.
      if (!this.layout.libraryShown()) this.browse.poke()
    }
    bindings.onBrowsePress = (): void => {
      if (this.perf.decks.some((d) => d.shift && !d.shiftLatched)) this.queueSelection()
      else this.layout.toggleBrowse()
    }
    this.engine.subscribe((s) => bindings.onState(s))

    let link: MidiLink | null = null
    try {
      link = await MidiLink.open(name)
    } catch {
      return // MIDI unavailable: the on-screen buttons still work
    }
    const decoder = new Flx4Decoder()
    link.onMessage((msg) => {
      const ev = decoder.decode(msg)
      if (ev !== null) bindings.handle(ev)
      // Buttons the app does not know yet go to the log, so they can be added.
      else if ((msg[0] & 0xf0) === 0x90 && msg[2] > 0) {
        console.info(
          '[audio] unknown button ' +
            Array.from(msg, (b) => b.toString(16).padStart(2, '0')).join(' ')
        )
      }
    })
    const onConnection = (connected: boolean): void => {
      bindings.onConnection(connected)
      this.engine.devicesChanged()
      this.patch({
        controllerConnected: connected,
        controllerSeen: this.view.controllerSeen || connected
      })
    }
    link.onConnection(onConnection)
    onConnection(link.connected)
  }

  // ---- loading ----

  queueSelection(first = false): void {
    const { picked, chosen } = this.library.view
    this.enqueue(picked.length ? picked : chosen ? [chosen] : [], first)
  }

  enqueue(paths: string[], first = false): void {
    const valid = paths.filter((path) => {
      const t = this.library.track(path)
      return t && t.status !== 'missing'
    })
    if (!valid.length) return
    this.layout.setLibraryShown(true)
    this.queue.add(valid, first)
  }

  hotCues(path: string): HotCues | null {
    for (const deck of [0, 1] as DeckId[]) {
      if (this.view.decks[deck].track?.path === path) return this.perf.decks[deck].hotCues
    }
    return savedHotCues(path)
  }

  private saveCues(path: string, cues: HotCues): void {
    localStorage.setItem(HOT_CUES_KEY + path, JSON.stringify(cues))
    for (const deck of [0, 1] as DeckId[]) {
      if (this.view.decks[deck].track?.path === path) this.perf.decks[deck].hotCues = cues.slice()
    }
    this.patch({})
  }

  async pickAndLoad(deck: DeckId): Promise<void> {
    if (this.refuseIfPlaying(deck)) return
    const paths = await window.api.pickAudioFiles()
    if (paths.length > 0) await this.loadPath(deck, paths[0])
  }

  /** The FLX4's LOAD buttons: the track chosen in the library. */
  private loadChosen(deck: DeckId): void {
    if (this.library.isEmpty) return void this.pickAndLoad(deck)
    // Show what is about to be loaded before loading it.
    if (!this.layout.libraryShown() && !this.browse.shown) return this.browse.poke()
    const { chosen } = this.library.view
    if (chosen === null) this.notify(deck, NOTICES.nothingChosen)
    else void this.loadPath(deck, chosen)
  }

  /** Loads to whichever deck is free: an empty one first, then a stopped one. */
  loadToFreeDeck(path: string): void {
    const free = ([0, 1] as DeckId[]).filter(
      (d) => !this.engine.state[d].playing && !this.view.decks[d].loading
    )
    const deck = free.find((d) => this.view.decks[d].track === null) ?? free[0]
    if (deck !== undefined) void this.loadPath(deck, path)
    else for (const d of [0, 1] as DeckId[]) this.notify(d, NOTICES.playing)
  }

  async loadPath(deck: DeckId, path: string): Promise<void> {
    if (this.refuseIfPlaying(deck)) return
    this.queue.cancel(deck)
    const token = ++this.loadToken[deck]
    this.patchDeck(deck, { loading: true, notice: null })
    const track = await this.prepare(path).catch(() => NOTICES.unreadable)
    if (token !== this.loadToken[deck]) return
    if (typeof track === 'string' || this.refuseIfPlaying(deck)) {
      this.patchDeck(deck, { loading: false })
      if (typeof track === 'string') this.notify(deck, track)
      return
    }
    this.install(deck, path, track, false)
    this.autoMix.loaded(path)
  }

  /** Nothing would be cut off by loading or starting a track here. */
  private deckFree(deck: DeckId): boolean {
    const { playing, scratching } = this.engine.state[deck]
    return !playing && !scratching && !this.view.decks[deck].loading
  }

  private readonly mixTracks: ({
    track: DeckTrack
    cues: HotCues
    mix: MixTrack & { path: string }
  } | null)[] = [null, null]

  /** Where a deck's track can be mixed. Worked out again only when its grid or cues change. */
  private mixTrack(deck: DeckId): (MixTrack & { path: string }) | null {
    const { track } = this.view.decks[deck]
    const cues = this.perf.decks[deck].hotCues
    if (track === null) return null
    const known = this.mixTracks[deck]
    if (known?.track === track && known.cues === cues) return known.mix
    const { path, grid, durationSec, zoom, sampleRate } = track
    const points = mixPoints(mixCues(zoom, sampleRate, durationSec, grid), cues, durationSec)
    const mix = { path, grid, durationSec, points }
    this.mixTracks[deck] = { track, cues, mix }
    return mix
  }

  private openEditor?: (path: string) => void

  onEditSample(open: (path: string) => void): () => void {
    this.openEditor = open
    return () => {
      this.openEditor = undefined
    }
  }

  editSample(path: string): void {
    this.openEditor?.(path)
  }

  async sampleSource(path: string): Promise<StudioSource> {
    const result = await this.prepare(path, true)
    if (typeof result === 'string') throw new Error(result)
    const { peaks, sampleRate, rb, own } = result
    return {
      name: this.library.track(path)?.title || splitName(path).name,
      channels: peaks.channels,
      sampleRate,
      grid: trackGrid(path, own, rb, peaks.grid),
      overview: peaks.overview,
      zoom: peaks.zoom
    }
  }

  private async prepare(path: string, forSample = false): Promise<Prepared | string> {
    // What rekordbox knew about the track, if it was imported. Asked for while the file is read.
    const fromRekordbox = window.api.library.rekordboxCues(path).catch(() => null)
    const ownGrid = window.api.library.ownGrid(path).catch(() => null)
    let bytes: ArrayBuffer
    try {
      bytes = await window.api.readFile(path)
    } catch {
      return NOTICES.unreadable
    }
    const rate = this.engine.output?.sampleRate ?? 48000
    const decoded = await decodeTrack(new OfflineAudioContext(2, 1, rate), bytes)
    if (!decoded.ok) return decoded.reason === 'too-long' ? NOTICES.tooLong : NOTICES.unreadable

    // Measured before the audio goes to the peaks worker, which takes it.
    const loudness = forSample
      ? null
      : trackLoudness(localStorage, path, decoded.channels, decoded.sampleRate)
    const known = this.library.track(path)
    const haveKey = known !== undefined && (known.key !== null || known.status === 'ready')
    let peaks: PeaksReply
    try {
      peaks = await this.computePeaks(decoded.channels, decoded.sampleRate, !forSample && !haveKey)
    } catch {
      return NOTICES.unreadable
    }
    const [rb, own] = await Promise.all([fromRekordbox, ownGrid])
    return {
      peaks,
      sampleRate: decoded.sampleRate,
      durationSec: decoded.durationSec,
      loudness,
      rb,
      own
    }
  }

  private install(deck: DeckId, path: string, decoded: Prepared, autoplay: boolean): void {
    const { peaks, loudness, rb, own } = decoded
    this.queuedLoad[deck] = autoplay
    this.previous[deck] = this.view.decks[deck].track
    this.previousCues[deck] = this.perf.decks[deck].hotCues.slice()
    this.previousMemory[deck] = this.perf.decks[deck].memoryCues
    this.engine.send({
      type: 'load',
      deck,
      autoplay,
      channels: peaks.channels,
      sampleRate: decoded.sampleRate
    })
    this.previousLoudness[deck] = this.loudness[deck]
    this.loudness[deck] = loudness
    this.sendAutoGain(deck)
    // rekordbox's grid wins: it may have been corrected there. One set in Backspin wins over both.
    const grid = trackGrid(path, own, rb, peaks.grid)
    this.perf.trackLoaded(deck, grid, savedHotCues(path) ?? rb?.hotCues ?? NO_HOT_CUES)
    this.perf.builds.setTrack(
      deck,
      grid,
      dropsIn(peaks.zoom, decoded.sampleRate, decoded.durationSec, grid),
      savedDrops(localStorage, path)
    )
    const memory = savedMemoryCues(localStorage, path) ?? memoryFromRekordbox(rb?.memoryCues)
    this.perf.setMemoryCues(deck, memory)
    // Like a CDJ with Auto Cue: start at the first memory cue.
    const first = this.perf.decks[deck].memoryCues[0]
    if (first !== undefined && !autoplay)
      this.engine.send({ type: 'setCue', deck, seconds: first.sec })
    this.patchDeck(deck, {
      loading: false,
      track: {
        path,
        grid,
        gridShifted: grid !== null && savedGridShift(path) !== 0,
        key: this.library.track(path)?.key ?? peaks.key,
        ...splitName(path),
        durationSec: decoded.durationSec,
        sampleRate: decoded.sampleRate,
        zoom: peaks.zoom,
        overview: peaks.overview
      }
    })
  }

  setAutoGain(on: boolean): void {
    this.autoGain = on
    localStorage.setItem(AUTO_GAIN_KEY, on ? 'on' : 'off')
    this.sendAutoGain(0)
    this.sendAutoGain(1)
  }

  /** The auto gain on a deck now, in dB, or null with no track or auto gain off. */
  autoGainDb(deck: DeckId): number | null {
    if (!this.autoGain || this.view.decks[deck].track === null) return null
    return 20 * Math.log10(autoGainFor(this.loudness[deck]))
  }

  private sendAutoGain(deck: DeckId): void {
    const gain = this.autoGain ? autoGainFor(this.loudness[deck]) : 1
    this.engine.send({ type: 'autoGain', deck, gain })
  }

  private refuseIfPlaying(deck: DeckId): boolean {
    if (!this.engine.state[deck].playing) return false
    this.notify(deck, NOTICES.playing)
    return true
  }

  private computePeaks(
    channels: Float32Array[],
    sampleRate: number,
    wantKey: boolean
  ): Promise<PeaksReply> {
    return new Promise((resolve, reject) => {
      const id = ++this.peaksId
      this.peaksWaiting.set(id, { resolve, reject })
      const req: PeaksRequest = {
        id,
        channels,
        sampleRate,
        zoomSamplesPerBucket: ZOOM_SAMPLES_PER_BUCKET,
        overviewPoints: OVERVIEW_POINTS,
        wantKey
      }
      this.peaksWorker.postMessage(
        req,
        channels.map((c) => c.buffer as ArrayBuffer)
      )
    })
  }

  // ---- on-screen transport (for preparing tracks without the controller) ----

  togglePlay(deck: DeckId): void {
    this.engine.send({ type: this.engine.state[deck].playing ? 'pause' : 'play', deck })
  }
  cue(deck: DeckId, down: boolean): void {
    this.engine.send({ type: down ? 'cueDown' : 'cueUp', deck })
  }
  seek(deck: DeckId, seconds: number): void {
    this.engine.send({ type: 'seek', deck, seconds })
  }

  /** Deck A is on the left of the keyboard, deck B on the right. See KEYS. */
  private listenToKeyboard(): void {
    const held = new Set<string>()
    addEventListener('keydown', (ev) => {
      if (ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey) return
      // Typing a search must not play a deck.
      if (
        ev.defaultPrevented ||
        (ev.target instanceof Element &&
          ev.target.closest('input, textarea, select, [contenteditable], [role=dialog]'))
      )
        return
      if (ev.code === 'KeyN') {
        ev.preventDefault()
        this.queueSelection(ev.shiftKey)
        return
      }
      const key = KEYS[ev.code]
      if (key === undefined) return
      ev.preventDefault()
      held.add(ev.code)
      this.key(key, true, ev.shiftKey)
    })
    const up = (code: string): void => {
      if (held.delete(code)) this.key(KEYS[code], false, false)
    }
    addEventListener('keyup', (ev) => up(ev.code))
    // Switching to another window must not leave a key stuck down.
    addEventListener('blur', () => [...held].forEach(up))
  }

  private key([deck, action]: KeyAction, down: boolean, shift: boolean): void {
    if (action === 'cue') this.cue(deck, down)
    else if (typeof action === 'number')
      this.perf.pad(deck, this.perf.decks[deck].padMode, action, down, shift)
    else if (!down) return
    else if (action === 'play') this.togglePlay(deck)
    else if (action === 'sync') this.perf.toggleSync(deck)
    else this.perf.loopToggle(deck)
  }

  // ---- change notification for React ----

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
  getView = (): View => this.view

  private patch(part: Partial<View>): void {
    this.view = { ...this.view, ...part }
    for (const cb of this.listeners) cb()
  }
  private patchDeck(deck: DeckId, part: Partial<DeckView>): void {
    const decks: [DeckView, DeckView] = [this.view.decks[0], this.view.decks[1]]
    decks[deck] = { ...decks[deck], ...part }
    this.patch({ decks })
  }
  private notify(deck: DeckId, message: string): void {
    this.patchDeck(deck, { notice: message })
    const t = this.noticeTimer[deck]
    if (t !== null) clearTimeout(t)
    this.noticeTimer[deck] = setTimeout(() => {
      this.noticeTimer[deck] = null
      this.patchDeck(deck, { notice: null })
    }, NOTICE_MS)
  }
}

let started: Promise<Session> | null = null
/** The one session for this window. */
export function getSession(): Promise<Session> {
  started ??= Session.start()
  return started
}

/** DJ_WEB_LATENCY: a named hint or a number of seconds; anything else means the default. */
function parseLatency(value: string | null): AudioContextLatencyCategory | number | undefined {
  if (value === null) return undefined
  if (value === 'interactive' || value === 'balanced' || value === 'playback') return value
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/** Developer self-test (DJ_SELFTEST=<file>, or two files with a comma): load, play briefly, report, quit. */
async function selfTest(session: Session, paths: string): Promise<void> {
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const [path, second = path] = paths.split(',')
  const t0 = performance.now()
  await session.loadPath(0, path)
  const loadMs = Math.round(performance.now() - t0)
  await wait(200)
  session.togglePlay(0)
  await wait(1500)
  let synced: unknown = null
  let looped = false
  const extra = Number(await window.api.selfTestSeconds())
  if (extra > 0) {
    const { perf, engine } = session
    await session.loadPath(1, second)
    session.togglePlay(1)
    await wait(300)
    perf.toggleSync(1)
    perf.pad(0, 'hotcue', 0, true)
    perf.fxToggle()
    await wait(700)
    // How far apart the two decks' beats are, in milliseconds.
    const [a, b] = session.view.decks.map((d) => d.track?.grid)
    if (a && b) {
      const beats = [a, b].map(
        (g, i) => ((engine.state[i].positionSec - g.firstBeatSec) * g.bpm) / 60
      )
      const apart = beats[0] - beats[1]
      synced = {
        bpm: [perf.bpm(0), perf.bpm(1)],
        beatsApartMs: ((apart - Math.round(apart)) * 60000) / (perf.bpm(0) ?? 120)
      }
    }
    perf.pad(1, 'beatloop', 4, true)
    await wait(extra * 1000)
    looped = engine.state[1].looping
    perf.pad(1, 'beatloop', 4, true)
    perf.fxToggle()
    perf.toggleSync(1)
    await wait(100)
    session.togglePlay(1)
  }
  const playing = session.engine.state[0]
  await session.loadPath(0, path) // must be refused: the deck is playing
  const refusedNotice = session.view.decks[0].notice
  session.togglePlay(0)
  await wait(200)
  const pads = session.perf.decks[0]
  window.api.selfTestDone({
    synced,
    looped,
    hotCue: pads.hotCues[0],
    dropouts: session.view.dropouts,
    output: session.engine.output,
    loadMs,
    track: session.view.decks[0].track?.name ?? null,
    durationSec: playing.durationSec,
    positionAfter1500ms: playing.positionSec,
    wasPlaying: playing.playing,
    refusedNotice,
    clearedHotCue: (session.perf.clearHotCue(0, 0), pads.hotCues[0] === null),
    pausedAfter: !session.engine.state[0].playing
  })
}

void window.api.selfTestFile().then((path) => {
  if (path !== null) void getSession().then((s) => selfTest(s, path))
})
