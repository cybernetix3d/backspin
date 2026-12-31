# Backspin

A two-deck DJ app for the Pioneer / AlphaTheta DDJ-FLX4, in the spirit of rekordbox. It is built with
Electron, React and TypeScript. It runs on Windows and macOS, and it works without the controller too,
using the on-screen decks, mixer and keyboard.

What it does today:

- A library with BPM, key, beat grid and bar analysis, playlists, and rekordbox XML import.
- Two decks with hot cues, loops, beat jump, Beat Sync with a Master deck, and grid nudging.
- Up next with opt-in continuous playback on one deck, plus key and tempo suggestions.
- Auto mix, which plays Up next hands-free: it swaps between the decks and beat matches each blend.
- Genre and group editing, with filters for both. The music files stay untouched.
- Optional automatic mix cues on pads A–D and a cue editor in every view.
- Right-click the library header to show or hide columns. Ctrl+A (Cmd+A on Mac) selects the filtered list for batch actions.
- A mixer with EQ, filter, Beat FX and the FLX4's Smart CFX and Smart Fader.
- A pad editor for cutting samples and programming build-ups into a drop.
- Set recording to WAV or MP3.

## How to use it

Everything is in the [user guide](docs/user-guide.md), which is the same text as **Help** in the app (F1).
Some places to start:

- [Getting started](docs/user-guide.md#getting-started)
- [Quick tips](docs/user-guide.md#quick-tips)
- [Pad editor](docs/user-guide.md#pad-editor): cut samples and program build-ups
- [Keyboard](docs/user-guide.md#keyboard)
- [Fixing problems](docs/user-guide.md#fixing-problems)

Short tips also show in the corner of the library while nothing is playing. Turn them off on the tip itself,
or in Help.

## Getting started

You need Node 22 and npm.

```
npm install
npm run dev
```

`npm run dev` opens the app with hot reload. `npm start` builds the app and runs the build. Plug the FLX4 in
before or after starting the app; it is found either way.

### Lower-latency sound on Windows (optional)

By default, sound goes through the browser's audio output. On Windows there is also a native WASAPI output
written in Rust (`native/`). It has lower latency, and the app uses it automatically once it is built:

```
npm run native:build
```

This needs Rust (stable, from rustup) and the Visual Studio C++ build tools. It writes `native/dj-audio.node`,
which git ignores. Installers built after this include it. `npm run native:test` runs its tests. Leave it out on
a Mac. Restart Backspin after building. The default Windows endpoint stays in shared mode, with
the audio buffer sized to the driver's period. The FLX4 still tries exclusive mode. The native
latency figure estimates the delay from the playback buffers and excludes any extra hardware delay.

## Checks

Pull requests to main run the test suite, build the Mac app and check playback on macOS.
To exercise the library and two-deck workflow locally with a temporary profile, run
`npm run build` followed by `node scripts/check-live-mix.mjs`. `node scripts/check-pad-editor.mjs` does the
same for the pad editor, and `node scripts/check-auto-mix.mjs` lets auto mix play four tracks, then times the
beats in a recording of it. Before opening a pull request, run:

```
npm test
npm run typecheck
npm run lint
```

## Changing the help

The words are in `src/renderer/src/helpText.ts`, and the tips in `src/renderer/src/tips.ts`. Do not edit
`docs/user-guide.md` by hand: a test fails when it differs from the app. After changing the words, run:

```
npm run docs:guide
```

## Building installers

```
npm run build:win
npm run build:mac
npm run build:linux
```

The installers go to `dist/`. The Windows installer adds Start menu and desktop shortcuts. The icons are in
`build/` (`icon.ico`, `icon.icns`, `icon.png`), and `resources/icon.png` is the window icon. Installer settings
are in `electron-builder.yml`. Each installer must be built on its own platform, and the Mac build is not
signed or notarised.

No Mac to hand? On GitHub open Actions, choose Mac dmg and press Run workflow. The dmg (Apple Silicon) is at the
bottom of the finished run for 14 days.

## Where things are

| Path                    | What it holds                                                                                      |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| `src/main/`             | Electron main process: window, library database (SQLite via `node:sqlite`), file access, recording |
| `src/preload/`          | The bridge between the window and the main process (`window.api`)                                  |
| `src/renderer/src/`     | The interface, in React. `session.ts` ties the engine, controller and library together             |
| `src/audio/`            | Sound: `engine.ts` runs the AudioWorklet, `core/` holds the DSP (transport, mixer, effects, tempo) |
| `src/audio/beatgrid.ts` | BPM, beat grid, and bar and phrase detection                                                       |
| `src/controller/`       | The FLX4 (MIDI, mapping, lights) and the deck logic it drives: sync, master, pads, loops, mixer    |
| `src/shared/`           | Types and parsers used by both processes, such as the rekordbox XML reader                         |
| `native/`               | Optional Rust WASAPI output for Windows                                                            |
| `tests/`                | Vitest tests, laid out like `src/`                                                                 |
| `docs/`                 | The user guide (`user-guide.md`), design notes, checklists and the handover                        |

## Saved data

- Library: `library.db` in the app's user data folder: `%APPDATA%\backspin` on Windows and
  `~/Library/Application Support/backspin` on a Mac. An installed copy uses `Backspin` instead.
- Settings such as the grid shift, recording format and panel layout: the window's local storage, in that
  same folder.
- Recordings: `Music/Backspin Recordings`.

## Developer switches

Set these as environment variables before starting the app.

| Variable                                | Effect                                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `DJ_NO_CONTROLLER=1`                    | Leaves the FLX4 alone, so a second copy can run beside one using it                                |
| `DJ_RECORDINGS=<folder>`                | Saves recordings in another folder                                                                 |
| `DJ_FORCE_WEB_AUDIO=1`                  | Uses the browser audio output even when the native one is built                                    |
| `DJ_WEB_LATENCY=interactive` or seconds | Sets the browser output's buffer size                                                              |
| `DJ_SELFTEST=<audio file>`              | Loads and plays the file, prints a report and quits. `DJ_SELFTEST_SECONDS=<n>` adds a two-deck run |
| `DJ_STARTUP_CHECK=1`                    | Prints the time until the window shows, then quits                                                 |

To try a copy with its own library, without touching yours:

```
npx electron-vite build
DJ_NO_CONTROLLER=1 npx electron . --user-data-dir=<temp folder> --remote-debugging-port=9333
```

## Licence

Backspin is open source under the [MIT licence](LICENSE). These parts keep their own licences, with the full
texts in [`licenses/`](licenses):

- MP3 recording uses [`@breezystack/lamejs`](https://github.com/shijinyu/lamejs), a JavaScript port of
  [LAME](https://lame.sourceforge.io) (LGPL-3.0), unmodified. It is built into the main process bundle. To use
  a changed copy, replace it in `node_modules` and build the app again.
- The Big Shoulders and Hanken Grotesk fonts are under the SIL Open Font License 1.1.

Many of the FLX4's MIDI values come from the [Mixxx](https://mixxx.org) project's controller mapping, with thanks.

Backspin is not affiliated with or endorsed by AlphaTheta or Pioneer DJ. DDJ-FLX4 and rekordbox are their
trademarks.
