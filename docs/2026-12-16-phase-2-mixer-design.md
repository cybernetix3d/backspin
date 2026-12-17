# Phase 2: mixer and headphone cue

Date: 2026-12-16. Status: approved by Tim, built 2026-12-16; hardware check in `phase2-checklist.md`. Adds detail to `2026-12-14-dj-app-design.md`.

## Intent

The FLX4 has no mixer inside it: every knob is a message and the app does the mixing. After this
phase Tim can do a real mix at home: cue the next track in the headphones, EQ it in, and blend across.

## Goals

- Per channel: trim, 3-band EQ, filter (CFX knob), channel fader, headphone cue button with its light.
- Crossfader, and the headphone mix knob (cue to master).
- The mixer panel from `design/mockup.html`, showing what the hardware is doing.
- The same mixer on Mac and Windows, no added delay, no clicks when a control moves, no dropouts.

## Not in this phase

On-screen mixer controls, effects, sharp crossfader curve, mic input, key lock, Sync.

## Approaches

1. **Mixer inside our own engine (chosen).** Built once, used by both the Mac and Windows audio paths.
2. Browser audio effects: less maths to write, but Windows does not use the browser's audio, so the
   mixer would have to be built twice.
3. The FLX4 doing the mixing: not possible, it has no mixer.

## Decided by Tim

- Crossfader is a smooth blend: both tracks at full volume in the middle, each fading out gradually
  towards the far end.
- The look is the approved mockup, display only.

## How each control behaves (Claude's calls)

| Control | Left or down | Middle | Right or up |
|---|---|---|---|
| Trim | silent | unchanged | +9 dB |
| EQ high, mid, low | band fully killed | unchanged | +6 dB |
| Filter | low-pass closes | off | high-pass closes |
| Channel fader | silent | | full |
| Headphone mix | cued decks only | half each | master only |

- **Order:** deck, trim, EQ, filter, channel fader, crossfader, master (outputs 1-2).
- **Headphones (outputs 3-4):** taken after the filter and before the fader, so a deck can be heard
  with its fader down. Either, both or neither deck can be cued.
- **Too loud:** two full tracks add up to more than the sound card can take. A limiter on master and
  headphones catches peaks; below that level it does nothing.
- **Level meters:** per channel after trim, EQ and filter, on screen and on the FLX4's own level lights.
- **Starting positions:** the FLX4 does not report its knob positions (tested 2026-12-16). The app
  remembers the last positions and starts from those. Very first start: everything in the middle,
  channel faders down. A control not yet moved since the app started shows dimmed.
- **No FLX4 plugged in:** faders up and everything neutral, so a track can still be previewed.

## Controller messages (measured on Tim's unit, 2026-12-16)

Knobs and faders send two messages, coarse then fine (fine = coarse + 0x20).

| Control | Deck A | Deck B |
|---|---|---|
| Trim | B0 04 | B1 04 |
| EQ high / mid / low | B0 07 / 0B / 0F | B1 07 / 0B / 0F |
| Filter (CFX) | B6 17 | B6 18 |
| Channel fader | B0 13 | B1 13 |
| Cue button and light | 90 54 (from Mixxx, not yet seen) | 91 54 (from Mixxx, not yet seen) |

Shared: crossfader B6 1F, headphone mix B6 0C, headphone level B6 0D, master level B6 08, mic level B6 05.

## Still to check on the hardware

- The two cue buttons.
- Whether the master and headphone level knobs change the volume inside the FLX4. If they do, the app
  ignores their messages. If not, the app applies them.

## Done when

Automated tests cover the knob messages, crossfader curve, EQ and filter responses, and headphone
routing. Tim passes a hardware checklist on the Mac, including a 30-minute mix with no dropouts. The
Windows PC is checked afterwards.

## Left to the builder

Filter and limiter maths, smoothing times, meter speed, file layout.

## Changed after Tim first saw it (2026-12-16)

The on-screen mixer is drawn like the FLX4's own mixer section: pots with their values, in the hardware's layout. It also shows the mic, headphone and master level knobs (the app assumes the hardware acts on those itself), and the master cue button now works.

Added 2026-12-17: the knobs and faders can also be dragged with the mouse, as a backup (up or down for knobs and channel faders, sideways for the crossfader, double-click puts a knob back to centre). A drag counts as the hardware moving, so the next move of the real control takes over from wherever it is. The master, headphone and mic level knobs act inside the FLX4, so they still only show. The tempo faders on the decks drag the same way.
