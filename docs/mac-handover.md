# Picking this up on the Mac

**For where things stand now, read `docs/handover.md` first.** This page is the background.

Written 2026-12-14 on the Windows PC. Read this first, then `docs/2026-12-14-dj-app-design.md` (the
approved design) and the "Rulings" section at the end of `docs/2026-12-14-dj-app-build-plan-phase-0-and-1.md`.

## What this is

Backspin: Tim's own two-deck DJ app for the AlphaTheta DDJ-FLX4, in the spirit of rekordbox.
Electron + React + TypeScript. The Mac (M2, FLX4 on USB-C) is his main DJ machine.

## Getting it running

```
npm install
npm run build
npm start
```

Tests: `npx vitest run` (68 should pass). Rust is not needed on the Mac yet.

## State of the build

Phase 1 (two working decks) is built and passes its automated tests. On Windows with the FLX4:
play, cue, tempo fader, jog, load buttons and lights work; tempo fader direction is confirmed.

On the Mac nothing has been run. The app will start on the browser-audio path
(`src/audio/worklet/engine.worklet.ts`, set up in `Engine.startWeb` in `src/audio/engine.ts`),
because the native output module (`native/`) is Windows-only.

## First jobs on the Mac, in order

1. **Does it start and play at all?** `npm start`, load a track with the on-screen Load button, press Play.
2. **Get sound to the FLX4 on four channels.** `startWeb` currently opens the default output in
   stereo. It needs to pick the FLX4 (`AudioContext` `sinkId`, device found by label via
   `navigator.mediaDevices.enumerateDevices()`), set `destination.channelCount = 4` with
   `channelInterpretation = 'discrete'`, and create the worklet node with `outputChannelCount: [4]`.
   `mixBlock` already writes master to channels 1-2 and headphones to 3-4. (Done: see `startWeb` in
   `src/audio/engine.ts`.)
3. **Measure the delay** (`baseLatency + outputLatency`). Target 20 ms or less, and Tim's hands decide.
   If the browser path is too slow on macOS, the plan is a macOS backend for the native module
   (CoreAudio, e.g. through the `cpal` crate) behind the same interface as `native/src/wasapi_out.rs`.
4. **Run `docs/phase1-checklist.md`** with Tim. Still unmeasured: one full jog turn should move about
   1.8 s (`JOG_TICKS_PER_REV` in `src/controller/flx4.ts`), and the jog top is assumed to send CC 22.

## Progress on the Mac (2026-12-14, end of day)

- Jobs 1-3 done: the app runs, sound goes to the FLX4 on 4 channels (master and headphones both heard),
  delay is about 11 ms with no dropouts in a 3-minute run. Tim: 11 ms feels tighter than 20 ms.
- Job 4 started. Jog measured over 5 full turns (2026-12-15, deck A): top is CC 22 as assumed,
  3586 ticks = 717 a turn, so `JOG_TICKS_PER_REV = 720` is right. Edge is CC 21, 3991 ticks =
  about 800 a turn (earlier single turns read 950-1030, so treat the edge figure as rough). The
  edge only drives nudge (its own scale) and paused stepping, where 10% does not matter; code left
  as is.
- Phase 1 checklist passed on the Mac (2026-12-15); results at the end of `docs/phase1-checklist.md`.
  The jog edge nudge was too weak (one tick per message, so the bend never passed ~0.4%); it now
  follows edge speed, and Tim says it feels about right. 100-minute two-deck run: 0 dropouts.
  No click on load while the other deck plays (the Windows fault does not show here).
  `spike/` deleted 2026-12-15 (it is in git history before that date if ever needed). 
- Library and tabbed panels built 2026-12-16, see `docs/library-and-panels.md`.
- Sync, pads, loops and effects built 2026-12-16, see `docs/performance-controls.md`.
- Phase 2 (mixer and headphone cue) built 2026-12-16, see `docs/2026-12-16-phase-2-mixer-design.md`.
  Next: Tim runs `docs/phase2-checklist.md` on the Mac, then on the Windows PC.

## Known faults

- **Windows only:** sound once turned slow and distorted after about a minute. Never reproduced;
  see the last section of `docs/phase0-results.md`.
- **Loading a track while the other deck plays caused a click** in long test runs on Windows
  (2 to 4 underruns at the moment of the load). Not fixed. Check whether it happens on the Mac.

## How Tim works

- He dictates; read typos tolerantly. Discuss before anything non-trivial, be brief, plain language.
- No coloured stripes on the edges of cards or panels. The approved look is `src/renderer/src/styles/tokens.css`
  (FLX4 colours, no neon).
- No attribution lines in commits. Ask before pushing.

## Developer aids

- `DJ_SELFTEST=<audio file>` loads and plays a file, prints a report and quits.
  `DJ_SELFTEST_SECONDS=<n>` adds a long two-deck run; `DJ_SELFTEST_SHOT=<png>` saves a picture.
- `node scripts/make-test-tone.mjs <out.wav> <seconds> [0 for silence]` makes a test file.
- The app prints `[audio]` lines (output opened, dropouts, health every 10 s).
- `DJ_WEB_LATENCY=interactive` (or a number of seconds) overrides the browser path's buffer size.
  The default asks for the smallest (128 frames): about 11 ms in all on the M2 with the FLX4,
  against about 20 ms for `interactive`. A 3-minute two-deck run at 11 ms had no dropouts.
