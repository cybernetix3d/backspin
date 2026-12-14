# DJ App, Phases 0 and 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove the DDJ-FLX4 works with an Electron app on Windows and Mac (Phase 0), then deliver an app where two decks load local files and are played, cued, pitched, nudged and scratched from the controller, with waveforms (Phase 1).

**Architecture:** Electron app. Audio runs in an AudioWorklet that hosts two deck transports and writes a 4-channel output (master 1-2, headphones 3-4). The transport and the FLX4 mapping are pure TypeScript with no browser dependencies, so they are unit tested. The renderer (React) only sends commands and draws state.

**Tech Stack:** Electron, electron-vite, TypeScript (strict), React, Vitest, Web Audio (AudioWorklet), Web MIDI. Use the latest stable versions at scaffold time.

**Spec:** `docs/2026-12-14-dj-app-design.md`. Read it before starting any task.

**Scope:** This plan covers Phases 0 and 1 of the spec only. Phases 2 to 7 each get their own plan, written after the phase before them is working, because Phase 0's result decides the audio output path.

## Global Constraints

- Runs on Windows 11 and macOS (Apple Silicon M2). No platform-specific code outside `src/main/`.
- Fully offline. No network requests, no telemetry, no CDN assets, fonts bundled locally.
- Audio must never wait on the interface or the disk. Nothing in `src/audio/worklet/` or `src/audio/core/` may allocate memory, log, or post more than one message per render call while processing.
- FLX4 output layout: master on channels 1-2, headphones on channels 3-4.
- Performance budgets: cold start to usable window 2 s or less; load button to playable 1.5 s or less for a 6-minute MP3; waveforms at 60 fps with both decks playing; controller press visible within one frame.
- Output latency target: 20 ms or less (`baseLatency + outputLatency`).
- Interface: no coloured accent stripes on the edges of cards or panels. Colour-code with tinted badges, chips or tonal surfaces.
- Supported files: MP3, FLAC, WAV, AAC/M4A. Maximum track length 30 minutes in this version (whole track is decoded to memory).
- Commits: no co-author or AI attribution lines.
- Windows shell: no inline multi-line scripts; no emoji in script output.

## Review Focus

1. **Unreadable or unsupported file loaded to a deck.** Expected: the deck shows a short error, stays empty, and the other deck keeps playing without a glitch. Test in Task 7.
2. **FLX4 unplugged while playing** (it is both the controller and the sound card). Expected: a clear "controller disconnected" message, no crash, and control and audio resume when it is plugged back in without restarting the app. Test in Task 6 (MIDI side) and manual check in Task 8 (audio side).
3. **Loading a track onto a deck that is playing.** Expected: refused, with a brief on-screen notice, as rekordbox's load lock does. Test in Task 4.
4. **Track longer than 30 minutes.** Expected: refused with a message that states the limit, rather than exhausting memory. Test in Task 7.
5. **Tempo fader and knob positions unknown at startup.** Expected: no sudden tempo jump. The deck stays at 0 percent until the fader is first moved, then follows it. Test in Task 6.

---

## File Structure

```
spike/                              Phase 0, throwaway, deleted after Task 1
  main.js, index.html, spike.js
docs/phase0-results.md              Phase 0 findings, kept
docs/design/mockup.html             approved visual mockup
src/main/index.ts                   window, permissions, file dialog
src/preload/index.ts                exposes pickAudioFiles() and readFile()
src/shared/types.ts                 DeckId, EngineCommand, EngineState, ControlEvent
src/audio/core/transport.ts         one deck's playback maths (pure)
src/audio/core/tempo.ts             fader value to playback rate (pure)
src/audio/worklet/engine.worklet.ts hosts two transports, writes 4 channels
src/audio/engine.ts                 renderer-side API over the worklet
src/audio/output.ts                 AudioOutput interface + Web Audio implementation
src/audio/decode.ts                 file bytes to PCM, with the length limit
src/audio/peaks.ts                  PCM to waveform peaks (pure)
src/controller/flx4.ts              MIDI bytes <-> ControlEvent / LED (pure)
src/controller/midi.ts              Web MIDI connect, reconnect, send
src/controller/bindings.ts          ControlEvent -> EngineCommand, state -> LEDs
src/renderer/                       React app: App, Deck, Waveform, styles/tokens.css
tests/                              mirrors src/ for the pure modules
```

---

### Task 1: Phase 0 hardware check (throwaway spike)

No tests; this is a spike. It is run by Tim on the Windows PC and again on the Mac, FLX4 plugged in.

**Files:**
- Create: `spike/main.js`, `spike/index.html`, `spike/spike.js`, `spike/package.json`
- Create: `docs/phase0-results.md`

- [ ] **Step 1: Build the spike.** A minimal Electron app (plain JS, no build step). `main.js` grants `midi`, `midiSysex` and `media` in both `session.setPermissionRequestHandler` and `setPermissionCheckHandler`. The page has four panels:
  - **MIDI in:** every message from an input whose name contains `DDJ-FLX4`, shown as hex (`status data1 data2`) with a running count, newest first.
  - **LEDs:** a button that sends note-on velocity `0x7F` then, one second later, velocity `0x00`, for every note number 0 to 127 on MIDI channels 1 to 10, so every LED the unit has flashes once.
  - **Audio:** list `audiooutput` devices; on choosing one, create `new AudioContext({ sinkId, latencyHint: 'interactive' })`, set `destination.channelCount = min(4, destination.maxChannelCount)`, `channelCountMode = 'explicit'`, `channelInterpretation = 'discrete'`. Two toggles: a 440 Hz tone to channels 1-2 and an 880 Hz tone to channels 3-4, routed through a `ChannelMergerNode(4)`. Show `maxChannelCount`, `sampleRate`, `baseLatency` and `outputLatency` in milliseconds.
  - **Feel test:** any pad press plays a short click on channels 1-2, so Tim can judge the delay by hand.
- [ ] **Step 2: Run on Windows.** `cd spike; npm install; npm start`. Tim checks and reports: messages appear when controls move; LEDs flash; 440 Hz is heard only on the speakers and 880 Hz only in the headphones; latency figures; whether the pad click feels immediate. If `maxChannelCount` is 2, set the FLX4 to Quadraphonic in Windows sound settings, restart the spike and re-check.
- [ ] **Step 3: Record jog and fader facts.** From the MIDI panel, note: messages for one full slow turn of a jog wheel touching the top, and touching only the edge (count of ticks per revolution); tempo fader messages end to end; whether moving nothing at startup produces any position messages.
- [ ] **Step 4: Run on the Mac.** Same checks. If `maxChannelCount` is 2, check Audio MIDI Setup for the FLX4's speaker configuration and re-check.
- [ ] **Step 5: Write `docs/phase0-results.md`.** Per machine: pass or fail against the three criteria in the spec (separate audio to 1-2 and 3-4; latency 20 ms or less and feels immediate; shared device works), any one-time OS setting needed with exact steps, jog ticks per revolution, and the raw hex for each control touched.
- [ ] **Step 6: Decide.** If both machines pass, continue with Task 2. If either fails, stop and tell Tim: the `AudioOutput` implementation in Task 4 must be replaced with a native output module, which needs its own short plan before Task 4.
- [ ] **Step 7: Commit** `docs/phase0-results.md`, delete `spike/`.

### Task 2: App scaffold

**Files:**
- Create: project root via electron-vite React + TypeScript template; `src/main/index.ts`, `src/preload/index.ts`, `src/shared/types.ts`, `vitest.config.ts`
- Test: `tests/smoke.test.ts`

**Interfaces:**
- Produces, in `src/shared/types.ts`:

```ts
export type DeckId = 0 | 1;
export type EngineCommand =
  | { type: 'load'; deck: DeckId; channels: Float32Array[]; sampleRate: number }
  | { type: 'eject'; deck: DeckId }
  | { type: 'play'; deck: DeckId }
  | { type: 'pause'; deck: DeckId }
  | { type: 'cueDown'; deck: DeckId }
  | { type: 'cueUp'; deck: DeckId }
  | { type: 'setRate'; deck: DeckId; rate: number }      // 1 = normal speed
  | { type: 'nudge'; deck: DeckId; bend: number }         // added to rate, 0 = none
  | { type: 'scratchStart'; deck: DeckId }
  | { type: 'scratchMove'; deck: DeckId; seconds: number } // signed audio seconds to move
  | { type: 'scratchEnd'; deck: DeckId }
  | { type: 'seek'; deck: DeckId; seconds: number };
export interface DeckState {
  loaded: boolean; playing: boolean; positionSec: number; durationSec: number;
  cueSec: number; rate: number; scratching: boolean;
}
export type EngineState = [DeckState, DeckState];
```

- Produces, on `window.api` from preload: `pickAudioFiles(): Promise<string[]>`, `readFile(path: string): Promise<ArrayBuffer>`.

- [ ] **Step 1:** `git init`, scaffold with electron-vite (React, TypeScript), enable `strict`, add Vitest, add `.gitignore` for `node_modules`, `out`, `dist`.
- [ ] **Step 2:** In `src/main/index.ts` grant `midi`, `midiSysex` and `media` permissions as in the spike; create the window with `show: false` and show it on `ready-to-show`; `contextIsolation: true`, `nodeIntegration: false`. Implement the two preload functions; the file dialog filters to `mp3, flac, wav, m4a, aac`.
- [ ] **Step 3:** Write `tests/smoke.test.ts` asserting `1 + 1 === 2`; run `npx vitest run`; expected: 1 passed.
- [ ] **Step 4:** Run `npm run dev`; expected: an empty window opens with no console errors. Time cold start of a production build (`npm run build` then launch); expected: window usable in 2 s or less. Record the figure in the commit message.
- [ ] **Step 5:** Commit.

### Task 3: Visual mockup for approval

The look is Tim's to decide (spec goal 12). Nothing in `src/renderer/` beyond the scaffold is built before this is approved.

**Files:**
- Create: `docs/design/mockup.html` (static, self-contained, no network assets)
- Create: `src/renderer/styles/tokens.css`

- [ ] **Step 1:** Invoke the `frontend-design:frontend-design` skill. Design the main screen per the spec's "Screen layout": two zoomed waveforms stacked across the top, two decks side by side with overview waveform and BPM, tempo percent, elapsed and remaining time readouts and 8 hot-cue slots, a display-only mixer strip in the centre, library across the bottom half. Dark theme suited to a dim room. Deck 1 and deck 2 each have their own accent colour, applied through tinted badges and waveform colour, never edge stripes. Use realistic sample content (real-looking track names, BPMs, a drawn waveform).
- [ ] **Step 2:** Show `docs/design/mockup.html` to Tim. Revise until he approves.
- [ ] **Step 3:** Extract the approved colours, type scale, spacing and radii into CSS custom properties in `src/renderer/styles/tokens.css`. All later interface work uses only these tokens.
- [ ] **Step 4:** Commit.

### Task 4: Deck transport (pure playback maths)

**Files:**
- Create: `src/audio/core/transport.ts`, `src/audio/core/tempo.ts`
- Test: `tests/audio/core/transport.test.ts`, `tests/audio/core/tempo.test.ts`

**Interfaces:**
- Produces:

```ts
export class DeckTransport {
  constructor(outputSampleRate: number);
  load(channels: Float32Array[], sampleRate: number): boolean; // false if playing (load lock)
  eject(): void;
  apply(cmd: EngineCommand): void;          // every command type except 'load'
  process(outL: Float32Array, outR: Float32Array): void; // fills the whole block; silence if not sounding
  state(): DeckState;
}
export type TempoRange = 0.06 | 0.10 | 0.16 | 1.0;
export function faderToRate(fader01: number, range: TempoRange): number;
```

Behaviour the tests pin:

- Cue button follows CDJ convention. Paused and not at the cue point: `cueDown` sets the cue point to the current position. Paused at the cue point: `cueDown` plays while held and `cueUp` returns to the cue point and pauses. Playing: `cueDown` returns to the cue point and pauses.
- `process` reads at `rate + bend`, with interpolation between samples (cubic), and mono files play on both channels.
- Scratching: between `scratchStart` and `scratchEnd` the position follows `scratchMove` only (the platter), ignoring `rate`; each `scratchMove` is spread smoothly across the following blocks rather than jumped. On `scratchEnd`, a deck that was playing resumes at `rate`.
- Play and pause apply a 5 ms gain ramp so there are no clicks.
- Reaching the end pauses at the end. Position never goes below 0.
- `faderToRate`: `fader01` 0 is the fader at the top, 1 at the bottom, 0.5 centre. Top is slower (Pioneer convention): `rate = 1 + (fader01 - 0.5) * 2 * range`.

- [ ] **Step 1: Write failing tests** in `transport.test.ts`, each on a 1-second 44100 Hz ramp buffer where sample `i` has value `i / 44100`:
  - `plays at rate 1`: after `play`, one 128-frame `process` yields `outL[i]` within `1e-6` of `i / 44100`, and `state().positionSec` is `128 / 44100`.
  - `rate 2 advances twice as fast`: position after one block is `256 / 44100`.
  - `negative effective rate plays backwards`: seek to 0.5, `setRate` 1 with `nudge` -2, position decreases.
  - `pauses at end`: seek to 0.999, process 100 blocks, `playing` is false and `positionSec` equals `durationSec`.
  - `silent when paused`: every output sample is 0.
  - `cue sets point when paused`: seek 0.3, `cueDown`, `cueUp`; `cueSec` is 0.3 and `playing` is false.
  - `cue returns and pauses when playing`: after the above, `play`, process 10 blocks, `cueDown`; `positionSec` is 0.3, `playing` false.
  - `cue hold previews`: at the cue point paused, `cueDown`, process 10 blocks (position advanced, output non-zero), `cueUp`; position back to 0.3.
  - `load is refused while playing`: `load()` returns false and the track is unchanged; returns true after `pause`.
  - `scratch follows the platter`: playing, `scratchStart`, `scratchMove` of -0.1 s, process enough blocks to cover 50 ms; position is 0.1 s lower (within 1 ms) and `rate` had no effect; after `scratchEnd`, position advances again.
  - `resamples`: a 22050 Hz buffer on a 44100 Hz transport advances `positionSec` by `128 / 44100` per block.
  - `process allocates nothing`: spy that `Float32Array` is not constructed during 1000 `process` calls.
- [ ] **Step 2:** Tests in `tempo.test.ts`: `faderToRate(0.5, 0.10) === 1`; `faderToRate(0, 0.10)` is `0.9`; `faderToRate(1, 0.10)` is `1.1`; `faderToRate(1, 1.0)` is `2`; `faderToRate(0, 1.0)` is `0`.
- [ ] **Step 3:** Run `npx vitest run tests/audio/core`; expected: all fail, modules not found.
- [ ] **Step 4:** Implement both modules.
- [ ] **Step 5:** Run again; expected: all pass.
- [ ] **Step 6:** Commit.

### Task 5: Audio engine and output

**Files:**
- Create: `src/audio/output.ts`, `src/audio/worklet/engine.worklet.ts`, `src/audio/engine.ts`
- Test: `tests/audio/engine-mix.test.ts`

**Interfaces:**
- Consumes: `DeckTransport`, `EngineCommand`, `EngineState`.
- Produces:

```ts
// output.ts
export interface AudioOutput {
  start(deviceId: string | null): Promise<{ context: AudioContext; channels: 2 | 4; latencyMs: number }>;
  stop(): Promise<void>;
  onDeviceLost(cb: () => void): void;
  onDeviceBack(cb: () => void): void;
}
export class WebAudioOutput implements AudioOutput { /* ... */ }
export function findFlx4Output(devices: MediaDeviceInfo[]): string | null; // deviceId or null

// worklet: pure mixing function, exported for tests
export function mixBlock(decks: [DeckTransport, DeckTransport], out: Float32Array[]): void;

// engine.ts
export class Engine {
  static create(output: AudioOutput): Promise<Engine>;
  send(cmd: EngineCommand): void;
  subscribe(cb: (s: EngineState) => void): () => void; // called about 60 times a second
  readonly outputChannels: 2 | 4;
}
```

- `WebAudioOutput.start` uses the settings proven in Phase 0 (`docs/phase0-results.md`). With `deviceId` null (no FLX4) it opens the default device in stereo.
- `mixBlock` for this phase: both decks summed to `out[0]`, `out[1]` (master). When `out.length` is 4, `out[2]`, `out[3]` (headphones) get the same sum. The real mixer and cue bus replace this in Phase 2.
- The worklet posts one `EngineState` per render call at most, and `load` transfers the channel buffers (no copy).

- [ ] **Step 1: Write failing tests** in `engine-mix.test.ts`: with deck 0 playing a buffer of constant 0.25 and deck 1 a constant 0.5, `mixBlock` into 4 channels of 128 frames gives 0.75 on channels 0 and 1 and 0.75 on channels 2 and 3 (after the 5 ms ramp); into 2 channels gives 0.75 on both and does not throw. `findFlx4Output` returns the id of a device labelled `DDJ-FLX4` and null when absent.
- [ ] **Step 2:** Run; expected: fail.
- [ ] **Step 3:** Implement `mixBlock`, the worklet processor around it, `WebAudioOutput`, and `Engine`.
- [ ] **Step 4:** Run tests; expected: pass.
- [ ] **Step 5: Manual check.** Temporary button in the renderer that loads a file and sends `play`. Expected: track plays through the FLX4 master output; DevTools shows no "audio glitch" or dropped-render warnings over 2 minutes. Remove the button.
- [ ] **Step 6:** Commit.

### Task 6: FLX4 mapping and controller bindings

**Files:**
- Create: `src/controller/flx4.ts`, `src/controller/midi.ts`, `src/controller/bindings.ts`
- Test: `tests/controller/flx4.test.ts`, `tests/controller/bindings.test.ts`

**Interfaces:**
- Consumes: `EngineCommand`, `EngineState`, `faderToRate`.
- Produces:

```ts
// flx4.ts
export type ControlEvent =
  | { type: 'play' | 'cue' | 'shift' | 'jogTouch'; deck: DeckId; down: boolean }
  | { type: 'jogTurn'; deck: DeckId; surface: 'top' | 'side'; ticks: number } // signed
  | { type: 'tempo'; deck: DeckId; fader01: number }                          // 14-bit, 0..1
  | { type: 'load'; deck: DeckId }
  | { type: 'browseTurn'; ticks: number }
  | { type: 'browsePress'; down: boolean };
export type Led = { type: 'play' | 'cue'; deck: DeckId };
export class Flx4Decoder { decode(msg: Uint8Array): ControlEvent | null; } // stateful: joins 14-bit MSB/LSB
export function encodeLed(led: Led, on: boolean): number[];
export const JOG_TICKS_PER_REV: number;   // from docs/phase0-results.md

// midi.ts
export class MidiLink {
  static open(nameContains: string): Promise<MidiLink>;
  onMessage(cb: (msg: Uint8Array) => void): void;
  onConnection(cb: (connected: boolean) => void): void;  // fires on unplug and replug
  send(bytes: number[]): void;                            // no-op while disconnected
}

// bindings.ts
export class Bindings {
  constructor(send: (cmd: EngineCommand) => void, led: (bytes: number[]) => void);
  handle(ev: ControlEvent): void;
  onState(s: EngineState): void;      // drives LEDs; sends only changes
  onLoadRequest: (deck: DeckId) => void;
}
```

Source of truth for every byte value: AlphaTheta's "DDJ-FLX4 MIDI message list" PDF (from the DDJ-FLX4 support page), cross-checked against Mixxx's `Pioneer-DDJ-FLX4` mapping and the raw hex Tim recorded in `docs/phase0-results.md`. Where they disagree, the recorded hex wins. Save the PDF's relevant values as a comment table at the top of `flx4.ts`.

Binding rules:
- `play` down toggles `play`/`pause`. `cue` maps to `cueDown`/`cueUp`.
- `tempo` sends `setRate` with `faderToRate(fader01, 0.10)` (range switching arrives in Phase 3). **Until the first `tempo` event for a deck, no `setRate` is sent** (Review Focus 5).
- Jog with top touched (`jogTouch` down): `scratchStart`, then each `jogTurn` on `top` sends `scratchMove` of `ticks / JOG_TICKS_PER_REV * 1.8` seconds (one revolution is 1.8 s, a 33 1/3 rpm record); `jogTouch` up sends `scratchEnd`.
- Jog on `side`, deck playing: `nudge` with `bend = clamp(ticks * 0.004, -0.2, 0.2)`, returning to 0 when 50 ms pass with no ticks. Deck paused: `seek` by `ticks / JOG_TICKS_PER_REV * 1.8` seconds for fine positioning.
- LEDs: play LED lit while playing; cue LED lit while a track is loaded.

- [ ] **Step 1: Write failing tests** in `flx4.test.ts`, bytes taken from the sources above: play press and release on each deck; cue; jog touch; a jog turn of +1 and -1 on top and on side; a tempo MSB then LSB pair decoding to `fader01` within `1/16383` of expected at both ends and centre; load buttons; an unknown message returns null; `encodeLed` for play on deck 0 and deck 1, on and off.
- [ ] **Step 2: Write failing tests** in `bindings.test.ts` with a recording `send`: play toggles using engine state; no `setRate` before the first tempo event, one after; touch-turn-release yields `scratchStart`, `scratchMove` with the expected seconds, `scratchEnd`; side turns while playing yield `nudge` and then `nudge` 0 after 50 ms (fake timers); side turns while paused yield `seek`; `onState` sends an LED message only when play state changes; after `MidiLink` reports reconnect, `onState` resends all LEDs.
- [ ] **Step 3:** Run; expected: fail.
- [ ] **Step 4:** Implement the three modules. `MidiLink` listens for `statechange` and reattaches to ports by name on replug.
- [ ] **Step 5:** Run tests; expected: pass.
- [ ] **Step 6:** Commit.

### Task 7: Loading, waveforms and the deck interface

**Files:**
- Create: `src/audio/decode.ts`, `src/audio/peaks.ts`, `src/audio/peaks.worker.ts`
- Create: `src/renderer/App.tsx`, `src/renderer/Deck.tsx`, `src/renderer/Waveform.tsx`, `src/renderer/Notice.tsx`
- Test: `tests/audio/peaks.test.ts`, `tests/audio/decode.test.ts`

**Interfaces:**
- Consumes: `Engine`, `Bindings`, `MidiLink`, `window.api`, `tokens.css`.
- Produces:

```ts
// decode.ts
export const MAX_TRACK_SECONDS = 1800;
export type DecodeResult =
  | { ok: true; channels: Float32Array[]; sampleRate: number; durationSec: number }
  | { ok: false; reason: 'unreadable' | 'too-long' };
export function decodeTrack(ctx: BaseAudioContext, bytes: ArrayBuffer): Promise<DecodeResult>;

// peaks.ts
export interface Peaks { min: Float32Array; max: Float32Array; samplesPerBucket: number; }
export function computePeaks(channels: Float32Array[], samplesPerBucket: number): Peaks;
```

Interface behaviour:
- A track reaches a deck three ways: the FLX4 load button (opens the file picker until the library exists in Phase 5), a Load button on the deck, or dropping a file on the deck.
- Each deck shows: track file name, elapsed and remaining time, tempo percent to two decimals, play state, an overview waveform of the whole track with a playhead (click to seek when paused), and a zoomed waveform scrolling under a fixed centre playhead showing about 8 seconds.
- Waveforms draw on canvas inside `requestAnimationFrame`, reading the latest engine state from a ref, not React state, so a frame never triggers a React render. Overview peaks: 2 buckets per pixel of width. Zoomed peaks: 256 samples per bucket.
- Notices: "Could not read this file", "Tracks longer than 30 minutes are not supported yet", "Deck is playing, stop it to load", "Controller disconnected", shown per deck or app-wide through `Notice`, styled from tokens.
- With no FLX4, the app opens the default stereo output and the on-screen Load, play and cue buttons work for previewing (spec: "Without the controller").

- [ ] **Step 1: Write failing tests.** `peaks.test.ts`: a 1000-sample buffer alternating +0.5 and -0.25 with `samplesPerBucket` 100 gives 10 buckets, each `max` 0.5 and `min` -0.25; stereo input takes the extremes across channels; a final partial bucket is included. `decode.test.ts` with a stubbed context: a rejected `decodeAudioData` gives `{ ok: false, reason: 'unreadable' }`; a 1801-second buffer gives `too-long`; an 1800-second buffer is ok.
- [ ] **Step 2:** Run; expected: fail.
- [ ] **Step 3:** Implement `decode.ts`, `peaks.ts`, the worker, then the React components following `docs/design/mockup.html` and `tokens.css`.
- [ ] **Step 4:** Run `npx vitest run`; expected: all tests in the project pass.
- [ ] **Step 5:** Commit.

### Task 8: Phase 1 acceptance on the hardware

**Files:**
- Create: `docs/phase1-checklist.md` (the list below with results filled in)

- [ ] **Step 1: Tim runs this on the Windows PC with the FLX4,** using a production build:
  1. App opens and is usable within 2 s.
  2. Load a 6-minute MP3 to each deck; each is playable within 1.5 s. Also load one FLAC, one WAV, one M4A.
  3. Play, pause and cue behave as on rekordbox on both decks; play and cue LEDs match.
  4. Tempo fader changes speed and pitch together; the readout shows the percentage; no jump when first touched.
  5. Jog edge nudges a playing deck and releases cleanly; jog top scratches and feels immediate; jog fine-positions when paused.
  6. Both waveforms stay smooth with both decks playing (DevTools frame rate 60).
  7. Load a corrupt file and a file over 30 minutes while the other deck plays: correct notice, no audio glitch.
  8. Press load on a playing deck: refused with notice.
  9. Unplug the FLX4 while playing, plug it back: notice appears and clears, control and audio return without restarting.
  10. Leave both decks looping tracks for 30 minutes: no dropouts.
- [ ] **Step 2:** Fix anything that fails, with a test where one can be written, and re-run the failed items.
- [ ] **Step 3:** Commit the filled-in checklist. Phase 2 (mixer and headphone cue) gets its own plan; the Mac check comes after Phase 2, per the spec.

---

## Rulings made while building (2026-12-14)

- **Renderer code lives in `src/renderer/src/`**, the starter's layout, not `src/renderer/`. Cost if wrong: none, paths only.
- **Task 4 "plays at rate 1" test checks exact samples after the 5 ms start ramp**, not in the first block: the plan's test contradicted its own ramp requirement.
- **Task 5 is built on the native output, not `WebAudioOutput`.** Phase 0 showed Chromium audio at 52 ms on Windows. The engine (`EngineCore`) is host-independent; `native.worker.ts` hosts it on Windows and `engine.worklet.ts` hosts it on browser audio (the Mac's first path, and the fallback). `Engine.create` takes options instead of an `AudioOutput`; `findFlx4Output` is gone because the native side finds the device by name. `mixBlock` lives in `src/audio/core/mix.ts`. Cost if wrong: the Mac check may show browser audio is too slow there too, in which case the native module gets a macOS backend, as the spec already allows.
- **The native output also opens the default Windows device** (shared mode) so the app works for preparing tracks with no controller, and moves to the FLX4 when it appears without losing loaded tracks. Once the FLX4 has carried the sound, the app never falls back to the PC speakers mid-session; it waits for the controller.
- **Jog resolution 720 ticks per turn and tempo fader direction come from the Mixxx mapping**, not from a measurement on Tim's unit. Both are single constants in `flx4.ts` and are on the Phase 1 checklist. Cost if wrong: scratch distance is off, or the fader works backwards, until the constant is changed.
- **Jog top turn is CC 22** (Mixxx); only CC 21 was captured in Phase 0. Same cost and check as above.
- **Tracks are decoded at the output's sample rate** by the browser decoder, so the deck rarely has to resample.
- **Bindings release held controls on disconnect** (scratch, cue, nudge), beyond the plan: a controller that is gone cannot be holding anything.
- **Phase 1 screen omits the mixer panel, hot cues, BPM and library** from the mockup: those arrive with their phases. The big number is tempo percent until BPM analysis exists.
- **A developer self-test** (`DJ_SELFTEST=<file>`, optional `DJ_SELFTEST_SHOT=<png>`, `DJ_FORCE_WEB_AUDIO=1`) loads and plays a file in the real app and prints the result.
