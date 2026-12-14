# Phase 0 hardware check results

## MacBook Air M2 (2026-12-14, Electron 45.7.0 / Chromium 156, browser-audio path)

| Check | Result |
|---|---|
| 4-channel output | Pass. `maxChannelCount` 4 on `DDJ-FLX4 (2b73:0045)`, 44100 Hz. macOS names the channels MASTER L, MASTER R, PHONES L, PHONES R. |
| Master on channels 1-2 | Pass (Tim). Once silent at first; the app's routing was correct, so the cause was outside the app. |
| Headphones on channels 3-4 | Pass (Tim). |
| Latency | Pass. 128-frame buffer: 2.9 ms + 8 ms = about 11 ms. `interactive`: about 20 ms. CoreAudio fixed part 2.6 ms. Tim: 11 ms feels tighter. |
| Dropouts | None in a 3-minute two-deck run at 11 ms, including a load onto deck B while A played. |

## Windows 11 PC (2026-12-14, Electron 45.7.0 / Chromium 156)

| Check | Result |
|---|---|
| MIDI in and out | Pass. Ports are both named `DDJ-FLX4`. |
| Lights | Pass (Tim: everything else worked). |
| 4-channel output | Pass with no OS setting changed. `maxChannelCount` 4 on `Line (2- DDJ-FLX4) (2b73:0045)`. |
| Headphones on channels 3-4 | Pass (Tim). |
| Master on channels 1-2 | NOT TESTED YET. Tim had no speakers on the master output. |
| Latency | FAIL against the 20 ms target. `baseLatency` 10 ms + `outputLatency` 42 ms = 52 ms. Sample rate 48000. |
| Pad click feels instant | Not yet answered. |
| Shared device | Works (shared mode is what Chromium uses). |

Jog ticks per revolution: NOT MEASURED. Only 39 ticks (deck 1) and 6 ticks (deck 2) were recorded, all on CC `21`. No turn with the top touched was captured. Re-measure in the real app.

### Decision: native output on Windows (Tim, 2026-12-14)

Tim chose to build the low-latency path now rather than wait for the Mac result. What was measured on this PC with the FLX4:

| Route | Channels | Latency | Verdict |
|---|---|---|---|
| Chromium Web Audio, default | 4 | 52 ms | too slow |
| Chromium with `--enable-exclusive-audio` | 2 | about 131 ms | worse, and loses the headphone pair |
| Windows shared mode, low-latency API | 4 | engine period fixed at 10 ms | no gain |
| Direct (WASAPI exclusive, event driven), 24-bit, 48 kHz | 4 | 3.33 ms buffer (160 frames) | works, zero late wakeups |

Built: `native/` (Rust, N-API), a small module that owns the device thread and a ring buffer. The engine thread pushes 128-frame blocks of 4-channel float audio; the device thread pulls them. With a 288-frame ring the total added delay is 12.7 ms, measured with zero dropouts over 10 s under CPU load from plain Node, and over 6 s from a worker inside Electron (`nodeIntegrationInWorker`). A 192-frame ring underruns constantly, so 288 is the floor for 128-frame blocks.

Consequences:
- Direct mode takes the FLX4 for the app alone while it runs. If another program is already playing through the FLX4, the module falls back to shared mode and reports why.
- The engine no longer runs in an AudioWorklet on Windows. It runs in a worker thread that feeds the native module. The engine code itself (transport, mixing) is unchanged and still plain TypeScript.
- The 44.1 kHz and 16-bit formats are also supported by the device in direct mode; 48 kHz 24-bit is used.
- Build needs Rust (`node scripts/build-native.mjs`). The build output must go to a short path: the Windows linker fails inside deep folders.

Still to confirm by ear: pad click feels instant through the native path (`spike/native-main.js`).

## macOS (M2)

Not run yet.

## MIDI messages observed (hex, status data1)

Identified with confidence from the data shape (14-bit pairs are MSB at `nn`, LSB at `nn + 20`). Names marked (?) are inferred and must be confirmed against the AlphaTheta MIDI list.

Per deck (`90`/`B0` = deck 1, `91`/`B1` = deck 2):

| Message | Control |
|---|---|
| `9n 0B` | Play |
| `9n 0C` | Cue |
| `9n 10`, `9n 11` | Loop in, loop out (?) |
| `9n 36` | Jog top touch |
| `9n 4D`, `9n 51`, `9n 53` | Loop section buttons (?) |
| `9n 58` | Beat sync |
| `91 1E` | Unknown, deck 2 only so far |
| `Bn 00` / `Bn 20` | Tempo fader, 14-bit |
| `Bn 04` / `Bn 24` | Trim, 14-bit |
| `Bn 07` / `Bn 27` | EQ high, 14-bit |
| `Bn 0B` / `Bn 2B` | EQ mid, 14-bit |
| `Bn 0F` / `Bn 2F` | EQ low, 14-bit |
| `Bn 13` / `Bn 33` | Channel fader, 14-bit |
| `Bn 21` | Jog turn, relative, centre `40` (values `3F`..`41` seen) |

Pads: `97 00`..`97 07` deck 1 hot cue mode, `99 00`..`99 07` deck 2. `99 10`, `99 14`, `99 17` are pads in another pad mode.

Mixer and browse (`96` / `B6`):

| Message | Control |
|---|---|
| `B6 1F` / `B6 3F` | Crossfader, 14-bit |
| `B6 17` / `B6 37` | CFX knob channel 1, 14-bit |
| `B6 18` / `B6 38` | CFX knob channel 2, 14-bit |
| `B6 08` / `B6 28` | Master level (?), 14-bit |
| `B6 0C` / `B6 2C` | Headphone mix (?), 14-bit |
| `B6 0D` / `B6 2D` | Headphone level (?), 14-bit |
| `B6 05` / `B6 25` | Mic level (?), 14-bit |
| `B6 40` | Browse knob turn, relative |
| `96 46`, `96 47` | Load deck 1, load deck 2 |
| `96 01`, `96 63` | Unknown (?) |

Beat FX (`94` / `95` / `B4`): `94 47` on/off (?), `94 4A`, `94 4B` select (?), `94 63` (?), `94 10`, `94 11`, `95 10`, `95 11` channel switch positions (?), `B4 02` / `B4 22` level/depth, 14-bit.

Buttons send `7F` on press and `00` on release.

## Long-run findings on Windows (2026-12-14, evening)

Tim heard the sound turn slow and distorted after about a minute of playing. Not reproduced in two
200-second runs of the real app (silent audio, both decks), but the runs showed the margins were too thin:

| Setting | Total delay | Late wake-ups of the sound card thread | Engine underruns |
|---|---|---|---|
| 3.3 ms period, 288-frame buffer | 12.7 ms | 4 in 200 s (about one click a minute) | 0 while playing |
| 5.3 ms period, 384-frame buffer | 18.7 ms | 0 in 194 s | 0 while playing |

- The app now uses the second row.
- It also asks Windows not to throttle the process or coarsen its timers, and Chromium not to slow
  the window when it is covered. Neither removed the late wake-ups on its own.
- **Open:** loading a track while a deck plays caused 2 to 4 underruns in these runs (a click on the
  playing deck). Not yet fixed.
- **Open:** the sustained slow, distorted sound is unexplained. The app logs health figures every
  10 seconds (`[audio] ... health`) and counts both kinds of dropout on screen, so the next
  occurrence will show which side failed.
