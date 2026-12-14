# Phase 0 hardware check results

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
