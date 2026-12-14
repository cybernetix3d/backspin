# DJ app for the DDJ-FLX4: design

Date: 2026-12-14. Working title: "DJ app" (name to be chosen by Tim).

## Intent

Tim wants his own two-deck DJ application, in the spirit of rekordbox and Traktor, that he controls from his AlphaTheta/Pioneer DDJ-FLX4. It is for mixing at home. It must cover the core of DJing well, and it must not get in the way: plug in the controller, open the app, play.

"As close to rekordbox as possible" means the same workflow and feature behaviour a rekordbox user expects (deck layout conventions, beat grids, hot cues, sync, the way the FLX4 controls behave). It does not mean copying rekordbox's artwork, name or exact visual design. The app has its own look.

## Goals

1. Works with the DDJ-FLX4 over USB on both Windows 11 and macOS, with no driver install and no setup beyond picking the device once.
2. Works fully offline. No account, no network calls.
3. Two decks playing local files (MP3, FLAC, WAV, AAC/M4A).
4. Analysis on import: BPM, beat grid, waveform (overview and zoomed), track length, and saved per track so it is done once.
5. Beat matching both ways: a Sync button (tempo and phase, using the beat grid) and fully manual with the tempo fader and jog wheels.
6. Mixer: trim, 3-band EQ, a filter knob per channel, channel faders, crossfader, headphone cue with cue/master mix.
7. Cue point, 8 hot cues per track on the pads, loops (manual in/out, auto beat loop, halve/double), beat jump.
8. Tempo fader changes pitch with speed by default (vinyl style). A Key Lock button per deck holds the pitch while tempo changes.
9. Two effects: echo (beat-synced) and reverb, on the FLX4's Beat FX section.
10. A library: add music folders, browse and search, sort by BPM, load to a deck from the controller's browse knob and load buttons.
11. Rock-solid audio. No dropouts, crackles or freezes during normal use.

12. It looks gorgeous (Tim's requirement). The look is Tim's to decide: before any interface is built he approves a visual mockup of the main screen, and the build follows it. No coloured accent stripes on the edges of cards or panels; colour-code with tinted badges, chips or tonal surfaces instead.
13. It is super fast (Tim's requirement). The numbers below are Claude's calls for what that means, measured on the Windows PC and the M2 Mac:
    - Cold start to a usable window: 2 seconds or less.
    - Load button to playable track: 1.5 seconds or less for a 6-minute MP3.
    - Waveforms scroll at 60 frames per second with both decks playing.
    - A controller press shows on screen within one frame and is heard within the 20 ms output latency.
    - Library search over 10,000 tracks returns as you type (50 ms or less).
    - Background analysis never slows any of the above.

## Non-goals (for the first version)

- Gig features: recording, broadcasting, DVS, 4 decks, video, lighting.
- Sampler, Pad FX, Keyboard and Key Shift pad modes.
- Smart Fader and Smart CFX (FLX4 features specific to rekordbox).
- Key detection and Key Sync. Tim said key is not a priority but Key Sync "would be cool". It is a later phase: it needs key detection added to analysis, then a button that shifts one deck's pitch to match.
- Importing the existing rekordbox library (cue points, grids). Later phase, via rekordbox's XML export. The first version analyses everything itself.
- Spotify. See "Later" below.
- Other controllers. The controller layer is written so another mapping can be added, but only the FLX4 is built and tested.

## Anti-goals

- Audio that glitches. A feature that risks dropouts is worse than no feature.
- Anything that needs the internet to work.
- Fiddly setup before each session.

## Constraints

- Two platforms: Windows 11 (development and testing machine, FLX4 can be plugged in) and macOS (Tim's main DJ machine, USB-C).
- The FLX4 has no hardware mixer. Every knob and fader is a MIDI message, and all mixing happens in the app. The FLX4 is also the sound card: 4 output channels, master on 1-2, headphones on 3-4.
- Personal use, not for distribution. Open-source licences of any kind are acceptable, but permissive ones are preferred in case that changes.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Web app in Chrome (Web Audio, Web MIDI) | Fastest, but a browser tab has weak file access and is not an "app" |
| **B** | **Desktop app with Electron, same web technology inside** | **Real app, full file access, one codebase for Windows and Mac. Carries the same 4-channel output risk as A** |
| C | Native audio engine (Rust or Swift) | Guaranteed multichannel and lowest latency, slowest to build, must be built per platform |

**Tim chose B.**

### The known risk in B, and the fallback

Headphone cueing needs the app to send different audio to channels 1-2 and 3-4 of the FLX4. Whether Chromium (inside Electron) exposes all 4 channels is unconfirmed on macOS, and on Windows 11 it may need the device set to "Quadraphonic" in sound settings.

So the first piece of work is a hardware check (Phase 0). It passes on a machine only if all three hold (Claude's calls):

- Separate audio reaches master (1-2) and headphones (3-4). A one-time operating-system setting is acceptable, provided the app detects when it is missing and shows the exact steps. Anything that has to be redone each session is a fail.
- Output latency is about 20 ms or less, measured, and Tim judges that scratching and cueing on the jog feel immediate.
- The device can be shared with system sounds; exclusive access is not required.

If all pass on both machines, the audio engine stays in Web Audio. If any fails on either, audio output moves to a small native output module inside the same Electron app, and everything else in this design is unchanged. The audio engine is therefore built behind one interface ("give me master and cue stereo buffers") so that swap is contained.

### Outcome (2026-12-14)

On Windows the built-in audio path measured 52 ms, so the fallback was taken (Tim's decision): audio output on Windows goes through a native module in `native/` that drives the FLX4 directly, at 12.7 ms. The engine runs in a worker thread feeding that module instead of in an AudioWorklet. Details and measurements are in `docs/phase0-results.md`. The Mac path is decided when the Mac is measured: Web Audio if it meets 20 ms, otherwise the same native module with a macOS backend.

## How it is built

These are Claude's calls unless marked as Tim's.

**Shell:** Electron, TypeScript, React for the interface, Vite for building. Waveforms drawn on canvas.

**Three separate workloads, kept apart so the interface can never stall the audio:**
- Audio engine on the audio thread (AudioWorklet). Each deck is a custom player reading from the decoded track in memory, which gives exact position, variable speed, reverse and scratching.
- Analysis in background workers, so importing 500 tracks does not affect playback.
- Interface and controller handling in the main window.

**Signal path per deck:** player -> key lock (when on) -> trim -> 3-band EQ -> filter -> effect send -> channel fader -> crossfader -> master. A copy taken before the channel fader goes to the headphone bus when that deck's cue button is on. Master goes to outputs 1-2, headphone bus (cue/master mix) to 3-4.

- EQ: 3 bands with full kill at minimum, as on a DJ mixer.
- Filter knob: centre is off, left sweeps a low-pass, right sweeps a high-pass. Mapped to the FLX4's CFX knob.
- Key lock: a time-stretch library running inside the worklet. First choice Signalsmith Stretch (MIT licence); Rubber Band (GPL) is the alternative. Builder verifies quality and CPU cost. When key lock is off the stretcher is bypassed completely, so default playback has no added latency.

**Analysis:**
- BPM and beat grid assume a constant tempo per track (true for nearly all electronic music, and rekordbox's default). Output is BPM to two decimals plus the position of the first downbeat.
- Manual correction, because no detector is always right: shift grid left/right, halve/double BPM, set downbeat here, tap tempo.
- Waveform: 3-band colour data (low/mid/high) at two resolutions, overview and zoomed.
- Results stored per track, keyed so that moving or renaming a file does not lose them.

**Sync:** Sync on a deck matches its tempo to the other deck and aligns the beat grids, then keeps them locked. Moving the tempo fader or nudging the jog while synced behaves as in rekordbox (nudge shifts phase, sync holds tempo). BPM, tempo percentage and a phase meter are always visible for manual mixing. Tempo range selectable: 6, 10, 16 percent and wide.

**Controller:** Web MIDI. One mapping file for the FLX4 built from AlphaTheta's MIDI message list and cross-checked against the Mixxx mapping. Covers: play, cue, sync, shift layer, jog (top touch scratches, outer edge nudges; searches when paused), tempo faders (14-bit), all mixer knobs and faders, crossfader, headphone cue buttons and mix, browse knob and load buttons, pad modes Hot Cue, Beat Loop and Beat Jump, loop in/out/4-beat/halve/double, Beat FX select, on/off, level and channel switch. LEDs are driven by the app so pads and buttons show real state. Unplugging and replugging the controller mid-session recovers by itself.

**Library:** a local database (SQLite) in the user's app-data folder holding tracks, analysis, cue points, loops and grid edits. Tag reading for title, artist, album, artwork. Interface: folder tree, track list with search and sortable columns (title, artist, BPM, length, date added), analysis progress.

**Screen layout:** two decks side by side with a scrolling zoomed waveform each (stacked across the top so beats can be lined up by eye), overview waveform, BPM/tempo/time readouts, hot cue markers; mixer state in the centre; library across the bottom half.

**Reliability:** audio never waits on the interface or the disk. A track is fully decoded to memory before it can play. Crash or force-quit loses nothing, since cues and grid edits save as they are made. Audio device loss shows a clear message and resumes when the device returns.

## Phases

Each phase ends with something Tim can use and try on the controller.

0. Hardware check (throwaway): MIDI in, LEDs out, 4-channel output on Windows and on the Mac. Decides the audio output path.
1. App shell and two decks: load a file, play, cue, tempo fader, jog nudge and scratch, waveform.
2. Mixer and headphone cue.
3. Analysis: BPM, beat grid, coloured waveforms, grid editing, Sync and phase meter.
4. Hot cues, loops, beat jump, pad LEDs, saved per track.
5. Library: folders, search, sorting, browse-knob loading, background analysis.
6. Key lock, echo and reverb.
7. Installers for both platforms. Builds are unsigned, since this is for personal use (Claude's call).

The Mac is an Apple Silicon M2 and is Tim's main DJ machine. Tim can switch to Claude on the Mac with the FLX4 plugged in, but wants the build kept efficient, so Mac checks happen at three points rather than every phase (Claude's call): Phase 0 (hardware check), after Phase 2 (the audio engine and mixer are complete, which is where platform differences live), and Phase 7. Day-to-day development and testing is on the Windows PC.

## Without the controller (Tim's decision)

Tim will never mix without the FLX4. Without it plugged in, the app is for preparing tracks only: browse and search the library, add folders and run analysis, load a track and preview it through the computer's default output, set and delete hot cues and loops, and correct beat grids, all with the mouse. There are no on-screen mixer controls (EQ, faders, crossfader, effects); the mixer area on screen only displays what the hardware is doing. Because the hardware is always the single source of mixer state, no soft-takeover logic is needed: on connect, the app reads the current knob and fader positions if the FLX4 reports them, otherwise each control takes effect the first time it is moved.

## Later (planned for, not built)

- **Spotify.** Needs a decision when the time comes. Spotify does not let third-party apps mix or download its audio, and streaming needs internet, so "play Spotify tracks on the decks" is not available to an app like this. What is possible: read Tim's Spotify playlists and match them against local files, to build playlists or show which tracks are missing. The library keeps a "source" field per track and playlist so this can be added.
- rekordbox library import (XML export: cue points, grids, playlists).
- Key detection and Key Sync.
- Recording a mix to a file.
- Sampler and Pad FX pad modes.

## Testing

- Automated: BPM and grid detection against generated click tracks and a small set of real tracks with known BPM; sync maths; controller mapping (message in, action out; state in, LED message out); EQ and filter responses.
- Manual hardware checklist per phase, run by Tim on the FLX4, on Windows first and on the Mac in Phase 7.
- A soak test: two decks looping for an hour with analysis running in the background, zero dropouts.

## Left to the builder

Project structure, state management, the exact DSP designs for EQ and filter, the beat detection algorithm, database schema, SQLite binding, tag-reading library, visual design details, installer tooling.
