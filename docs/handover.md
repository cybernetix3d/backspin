# Handover from 2026-12-16 (history)

Everything below has since been merged into `main`, and most of its gaps are built. For how the app works now, read
the [user guide](user-guide.md). For the code, read the [README](../README.md).

Written 2026-12-16, on the Mac. Older background: `docs/mac-handover.md` (set-up, how Tim works, developer aids)
and `docs/2026-12-14-dj-app-design.md` (the original design).

## Where the code is

Three branches, each built on the one before. Nothing is merged into `main` yet.

| Branch | Holds | Pull request |
|---|---|---|
| `mixer-and-performance-controls` | Mixer, sync, pads, loops, effects | #1, open, into `main` |
| `library-and-panels` | Library, tabs, FLX4 look, key, Beat Sync fixes | #2, open, into #1's branch |
| `set-recording` | Recording sets | None yet |

Merge in that order. The repo has no automatic checks on GitHub.
`npm start` builds and runs whichever branch is checked out.

## Set recording: built, testing cut short

The Record button is at the top right. One click starts it; stopping takes two, so a stray click cannot end a set.

- Records the master mix after faders, EQ, effects and limiter. The FLX4's Master Level knob does not change it,
  and headphone cueing is not in it. A microphone on the FLX4 is not recorded: the app never receives it.
- Saves 24-bit WAV to `Music/Backspin Recordings`, about 950 MB an hour. It will not start with under 1 GB free.
  Carries on in a second file near the 4 GB limit (about 4 hours).
- Or MP3 at 320 kbps (about 144 MB an hour): the WAV/MP3 switch beside Record, kept between sessions. Encoded with
  `@breezystack/lamejs` (LGPL, built into the main process bundle) in slices of about 2 ms, so nothing waits on it.
  Sound plays in the window's audio thread, so it cannot cause dropouts. Faster sound cards (88.2 or 96 kHz) are
  halved to fit MP3. On a test recording: 0 dropouts in 15 seconds with no recording, WAV or MP3.
- The file is complete after every third of a second, so a crash keeps the set. Closing the window asks first.
- Code: `src/audio/core/master-tap.ts` (collects), `src/main/recording.ts` (writes),
  `src/renderer/src/recorder.ts` and `RecordButton.tsx`.

Checked: unit tests compare the file with the engine's output sample by sample. In the real app, a 21-second tone
recorded during library analysis had no gaps and was playable after the app was killed mid-recording.

**Not checked yet:**
- Stopping with the button in the real app, "Show recording", and the question when closing the window.
- A real two-deck mix, listened back to.
- A long set (an hour or more), the disk filling up, and Windows.

`DJ_RECORDINGS=<folder>` saves recordings somewhere else, for testing.

## Next, in order

1. Finish the recording checks above, then open its pull request into `library-and-panels`.
2. Tim, on the real FLX4: how sync sounds on his own tracks, the browse knob and LOAD buttons, and the Smart Fader
   and Smart CFX buttons (their codes, `96 01` and `96 00`, are guesses; unknown buttons are printed in the log).
3. Windows: nothing since phase 1 has been run there.

## Known gaps

- Sync lines up beats, not bars. Beat grids cannot be corrected by hand.
- 9 of the 750 tracks in Tim's `Desktop/music` have no beat the app can find, so they cannot sync.
- AIFF files are skipped (32 in that folder). Key detection is a hint, not exact. No key lock.
- Not built: playlists, tag editing, rekordbox import, sampler, keyboard, key shift, Pad FX 2.
- Lint reports two old errors: `useFrame.ts` and `flx4.test.ts`.

## Trying a second copy without touching Tim's

```
npx electron-vite build
DJ_NO_CONTROLLER=1 npx electron . --user-data-dir=<temp folder> --remote-debugging-port=9333
```

It has its own library and leaves the FLX4 alone. Tim may have the app open and playing: check before closing it.
