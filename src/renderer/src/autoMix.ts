// Auto mix: plays the Up next list hands-free, swapping decks and beat matching each blend.
// It works the decks as a DJ would, through Beat Sync, the mixer and the queue. The page gets
// about 60 reports a second from the engine, and `update` decides what to do on each one.
import { planMix, type MixPlan, type MixTrack } from '../../audio/mixPlan'
import type { MixerState } from '../../controller/mixer'
import type { Performance } from '../../controller/performance'
import type { DeckId, EngineCommand, EngineState } from '../../shared/types'
import type { PlayQueue } from './playQueue'

/** After the DJ steps in, one deck has to play alone this long before auto mix carries on. */
export const HANDS_OFF_MS = 8000
/** The new track eases to its own tempo over this many beats. */
const EASE_BEATS = 32
/** Moving the crossfader all the way across, when it is not part of a blend. */
const SLIDE_MS = 1000
/** The crossfader is put on the playing deck's side this long before a blend. */
const READY_SEC = 2
/** A start or stop should show in the engine's reports well within this. */
const REPLY_MS = 1500
/** A blend is not started this long after its place has gone by: that was a jump. */
const LATE_SEC = 0.5
/** For this long after the start, a whole beat out is put right. The new deck is still quiet. */
const SETTLE_MS = 1500
/** Time for a correction to show before checking again. */
const RECHECK_MS = 300
/** A channel fader moved this far during a blend was moved on purpose. */
const FADER_MOVED = 0.05

const DECKS: DeckId[] = [0, 1]
const other = (deck: DeckId): DeckId => (deck === 0 ? 1 : 0)

export type MixPhase =
  | 'off'
  /** Waiting for the first track. */
  | 'starting'
  | 'playing'
  | 'mixing'
  /** The playing deck was stopped by hand. */
  | 'paused'
  /** The DJ has taken over. */
  | 'yours'

export interface AutoMixView {
  on: boolean
  phase: MixPhase
  /** The deck that is playing, or being mixed out of. */
  deck: DeckId
  /** The next track is on the other deck, ready to go. */
  ready: boolean
  /** Its beats can be matched. */
  matched: boolean
}

/** What auto mix needs from whatever loads the decks. */
interface Loader<T> {
  prepare(path: string): Promise<T | string>
  /** Nothing is playing, loading or being scratched on the deck. */
  available(deck: DeckId): boolean
  /** Loads without playing. */
  install(deck: DeckId, path: string, track: T): void
  track(deck: DeckId): (MixTrack & { path: string }) | null
}

interface Blend {
  from: DeckId
  to: DeckId
  plan: MixPlan
  startedAt: number
  /** When the new deck was first seen playing. */
  heardAt: number | null
  checkedAt: number
  /** Share of the blend done at `since`, and how long a whole one takes from there. */
  done: number
  since: number
  ms: number
  /** The old deck has stopped, so the blend is being finished quickly. */
  rushed: boolean
  faders: number[]
}

export class AutoMix<T> {
  view: AutoMixView = { on: false, phase: 'off', deck: 0, ready: false, matched: false }

  private readonly listeners = new Set<() => void>()
  private state: EngineState | null = null
  private next: { path: string; track: T | null } | null = null
  /** The mix that will start when the playing deck gets there. */
  private armed: MixPlan | null = null
  private blend: Blend | null = null
  private ease: { deck: DeckId; from: number; set: number; since: number; ms: number } | null = null
  /** Start the first track as soon as it is loaded. */
  private kick = false
  private yours = false
  private aloneSince: number | null = null
  private position = 0
  private now = 0
  /** Until then, the engine's reports may not show the last start or stop yet. */
  private replyBy = 0

  constructor(
    private readonly loader: Loader<T>,
    private readonly queue: PlayQueue<T>,
    private readonly perf: Performance,
    private readonly mixer: MixerState,
    private readonly send: (cmd: EngineCommand) => void
  ) {
    // Continuous play and auto mix would both start the next track.
    queue.subscribe(() => {
      if (queue.view.continuous) this.turn(false)
    })
  }

  getView = (): AutoMixView => this.view
  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private patch(part: Partial<AutoMixView>): void {
    const keys = Object.keys(part) as (keyof AutoMixView)[]
    if (keys.every((k) => this.view[k] === part[k])) return
    this.view = { ...this.view, ...part }
    for (const cb of this.listeners) cb()
  }

  /** On, it joins the deck that is playing, or starts the first queued track. */
  turn(on: boolean): void {
    if (on === this.view.on) return
    if (!on) {
      // A blend that has started is finished, so the music is never left half way.
      this.next = null
      this.armed = null
      this.kick = false
      this.yours = false
      this.patch({ on, ready: false, phase: this.blend ? 'mixing' : 'off' })
      return
    }
    const playing = DECKS.filter((d) => this.state?.[d].playing)
    if (playing.length === 0 && this.queue.view.paths.length === 0) return
    this.queue.enable(false)
    this.kick = playing.length === 0
    this.aloneSince = null
    let { deck } = this.view
    if (playing.length === 1) deck = playing[0]
    else if (this.kick) {
      // An empty deck first, so a track paused half way is not replaced without need.
      const chosen = this.queue.view.deck
      deck = this.loader.track(chosen) && !this.loader.track(other(chosen)) ? chosen : other(chosen)
    }
    this.patch({ on, deck, phase: this.blend ? 'mixing' : this.kick ? 'starting' : 'playing' })
  }

  /** A track loaded by hand while auto mix runs is the one to play next. */
  loaded(path: string): void {
    if (this.view.on) this.queue.add([path], true, false)
  }

  /** Seconds until the next blend, or until this one ends. Null when there is nothing to count. */
  countdown(): number | null {
    const { blend, armed, state } = this
    if (blend !== null) return Math.max(0, ((1 - this.progress(blend)) * blend.ms) / 1000)
    if (armed === null || state === null || this.view.phase !== 'playing') return null
    const s = state[this.view.deck]
    return Math.max(0, (armed.outAt - s.positionSec) / (s.rate > 0 ? s.rate : 1))
  }

  update(s: EngineState): void {
    const now = Date.now()
    const elapsed = Math.min(200, now - this.now)
    this.now = now
    this.state = s
    if (this.ease !== null) this.runEase(s)
    if (this.blend !== null) this.runBlend(this.blend, s)
    else if (this.view.on) this.watch(s, elapsed)
    this.position = s[this.view.deck].positionSec
  }

  // ---- between blends ----

  private watch(s: EngineState, elapsed: number): void {
    const playing = DECKS.filter((d) => s[d].playing)
    const first = this.queue.view.paths[0]
    // Started by hand: it is no longer the next one.
    if (first !== undefined && playing.some((d) => this.loader.track(d)?.path === first))
      this.queue.remove(first)

    if (this.now < this.replyBy) {
      if (playing.length !== 1 || playing[0] !== this.view.deck) return
      this.replyBy = 0
    }
    if (playing.length === 2) {
      this.takeOver(this.view.deck)
      return
    }
    if (playing.length === 0) return this.silent(s)

    const deck = playing[0]
    const target = other(deck)
    this.kick = false
    if (deck !== this.view.deck) {
      this.armed = null
      this.patch({ deck })
    }
    // Left part way across, our crossfader must not keep the only deck playing quiet.
    if (this.mixer.holdsCrossfader) this.slide(deck, elapsed)
    if (this.yours) {
      this.aloneSince ??= this.now
      if (this.now - this.aloneSince < HANDS_OFF_MS) return
      this.yours = false
    }

    const ready = this.fetch(target)
    const from = this.loader.track(deck)
    const to = this.loader.track(target)
    const { positionSec: at, rate, looping, scratching } = s[deck]
    const { armed } = this
    this.armed = null
    if (ready && from !== null && to !== null && !looping && !scratching) {
      if (
        armed !== null &&
        this.position <= armed.outAt &&
        at >= armed.outAt &&
        at - armed.outAt < LATE_SEC * rate &&
        this.loader.available(target)
      )
        return this.start(armed, deck, to.path, at)
      this.armed = planMix(from, to, rate, at)
      if (this.armed.outAt - at < READY_SEC * rate) this.slide(deck, elapsed)
    }
    this.patch({ phase: 'playing', ready, matched: this.armed?.matched ?? this.view.matched })
  }

  /** Nothing is playing: the track ran out, it was stopped by hand, or this is the start. */
  private silent(s: EngineState): void {
    this.armed = null
    this.aloneSince = null
    const over =
      this.kick || s[this.view.deck].ended || (this.yours && DECKS.some((d) => s[d].ended))
    const target = other(this.view.deck)
    if (!over && this.yours) return
    const ready = this.fetch(target)
    if (!over) return this.patch({ phase: 'paused', ready })
    this.yours = false
    if (ready && this.loader.available(target)) this.startAlone(target)
    else if (this.queue.view.paths.length === 0) this.turn(false)
    else this.patch({ phase: 'starting', ready })
  }

  /** Gets the first queued track ready, and onto `deck` if there is one free. True once it is there. */
  private fetch(deck: DeckId | null): boolean {
    const path = this.queue.view.paths[0]
    if (path === undefined || (deck !== null && this.loader.track(deck)?.path === path)) {
      this.next = null
      return path !== undefined
    }
    if (this.next?.path !== path) {
      const next: { path: string; track: T | null } = { path, track: null }
      this.next = next
      void this.loader
        .prepare(path)
        .catch(() => 'Could not read this file')
        .then((track) => {
          // The list changed, or auto mix was turned off, while the file was read.
          if (this.next !== next) return
          if (typeof track === 'string') {
            this.next = null
            this.queue.skip(path, track)
          } else next.track = track
        })
    }
    if (deck === null || !this.next?.track || !this.loader.available(deck)) return false
    const { track } = this.next
    this.next = null
    this.loader.install(deck, path, track)
    return this.loader.track(deck)?.path === path
  }

  private startAlone(deck: DeckId): void {
    const { perf } = this
    const track = this.loader.track(deck)
    if (track === null) return
    if (perf.decks[deck].synced && perf.master !== deck) {
      // It was following the deck that has stopped.
      if (track.grid !== null) perf.setMaster(deck)
      perf.easeRate(deck, 1)
    }
    this.mixer.holdCrossfader(deck)
    this.mixer.openChannel(deck)
    this.send({ type: 'seek', deck, seconds: 0 })
    this.send({ type: 'play', deck })
    this.kick = false
    this.replyBy = this.now + REPLY_MS
    this.queue.remove(track.path)
    this.patch({ deck, phase: 'playing', ready: false })
  }

  /** Moves the crossfader steadily to a deck's own side. */
  private slide(deck: DeckId, elapsed: number): void {
    const at = this.mixer.positions.crossfader
    if (at === deck) return
    const step = elapsed / SLIDE_MS
    this.mixer.holdCrossfader(deck === 0 ? Math.max(0, at - step) : Math.min(1, at + step))
  }

  // ---- blending ----

  private start(plan: MixPlan, from: DeckId, path: string, at: number): void {
    const { perf, mixer } = this
    const to = other(from)
    this.ease = null
    this.armed = null
    if (perf.smartFader) perf.toggleSmartFader()
    if (plan.matched) {
      perf.setMaster(from)
      if (!perf.decks[to].synced) perf.toggleSync(to)
    } else {
      for (const d of DECKS) if (perf.decks[d].synced) perf.toggleSync(d)
      perf.easeRate(to, 1)
    }
    mixer.holdCrossfader(from)
    mixer.swapBass(plan.matched)
    mixer.openChannel(to)
    // This report came just after the place itself: start the new track as far past its own.
    const seconds = Math.max(0, plan.inAt + (at - plan.outAt) * plan.slope)
    this.send({ type: 'loopOff', deck: to })
    this.send({ type: 'seek', deck: to, seconds })
    this.send({ type: 'play', deck: to })
    this.blend = {
      from,
      to,
      plan,
      startedAt: this.now,
      heardAt: null,
      checkedAt: this.now,
      done: 0,
      since: this.now,
      ms: plan.seconds * 1000,
      rushed: false,
      faders: mixer.positions.channels.map((c) => c.fader)
    }
    this.queue.remove(path)
    this.patch({ phase: 'mixing', deck: from, ready: false, matched: plan.matched })
  }

  private progress(b: Blend): number {
    return Math.min(1, b.done + (this.now - b.since) / b.ms)
  }

  private runBlend(b: Blend, s: EngineState): void {
    const { mixer } = this
    if (s[b.to].playing) {
      b.heardAt ??= this.now
    } else if (b.heardAt !== null || this.now - b.startedAt > REPLY_MS) {
      // Stopped by hand, or it never started: stay with the old track.
      return this.takeOver(b.from)
    }
    const p = this.progress(b)
    const moved = mixer.positions.channels.some(
      (c, i) => Math.abs(c.fader - b.faders[i]) > FADER_MOVED
    )
    if (!mixer.holdsCrossfader || moved) return this.takeOver(p > 0.5 ? b.to : b.from)
    if (!s[b.from].playing && !b.rushed)
      Object.assign(b, { rushed: true, done: p, since: this.now, ms: SLIDE_MS })
    mixer.holdCrossfader(b.from === 0 ? p : 1 - p)
    if (p >= 1) return this.finish(b, s)
    this.keepPhrase(b, s)
    if (this.view.on) this.fetch(null)
  }

  /**
   * Beat Sync puts the new deck on the nearest beat. If the page was busy when the blend began,
   * that can be the wrong one, so the bars would not line up. Put that right while it is quiet.
   */
  private keepPhrase(b: Blend, s: EngineState): void {
    const { plan, from, to, heardAt } = b
    if (!plan.matched || heardAt === null || this.now - heardAt > SETTLE_MS) return
    if (this.now - Math.max(heardAt, b.checkedAt) < RECHECK_MS) return
    if (DECKS.some((d) => s[d].scratching || s[d].looping) || !s[from].playing) return
    const wanted = plan.inAt + (s[from].positionSec - plan.outAt) * plan.slope
    const beats = Math.round((wanted - s[to].positionSec) / plan.beatSec)
    b.checkedAt = this.now
    if (beats !== 0) this.send({ type: 'shift', deck: to, seconds: beats * plan.beatSec })
  }

  private finish(b: Blend, s: EngineState): void {
    const { perf, mixer } = this
    const { from, to } = b
    this.blend = null
    mixer.holdCrossfader(to)
    mixer.swapBass(false)
    if (s[from].playing) this.send({ type: 'pause', deck: from })
    this.replyBy = this.now + REPLY_MS
    const { grid, rate } = perf.decks[to]
    if (grid !== null) {
      perf.setMaster(to)
      const ms = (EASE_BEATS * 60000) / (grid.bpm * rate)
      if (b.plan.matched && Math.abs(rate - 1) > 1e-4)
        this.ease = { deck: to, from: rate, set: rate, since: this.now, ms }
    }
    this.patch({ deck: to, phase: this.view.on ? 'playing' : 'off' })
  }

  /** The DJ did something auto mix must not fight. It waits until one deck is left playing. */
  private takeOver(deck: DeckId): void {
    this.blend = null
    this.armed = null
    this.mixer.swapBass(false)
    this.yours = this.view.on
    this.aloneSince = null
    this.patch({ deck, phase: this.view.on ? 'yours' : 'off', ready: false })
  }

  // ---- tempo ----

  /** Ease a track that was matched back to its own tempo, unless the DJ changes it. */
  private runEase(s: EngineState): void {
    const e = this.ease
    if (e === null) return
    const { rate } = this.perf.decks[e.deck]
    const p = Math.min(1, (this.now - e.since) / e.ms)
    if (Math.abs(rate - e.set) > 1e-9 || !s[e.deck].playing || this.perf.master !== e.deck) {
      this.ease = null
      return
    }
    e.set = e.from + (1 - e.from) * p
    this.perf.easeRate(e.deck, e.set)
    if (p >= 1) this.ease = null
  }
}
