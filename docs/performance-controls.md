# Performance controls

Built 2026-12-16, at Tim's request, ahead of the original phase order: tempo
detection, Beat Sync, hot cues, loops, beat jump, pad FX, Beat FX, Smart Fader
and Smart CFX, all drawn on screen like the FLX4. Buttons can be clicked; knobs,
faders and jogs only show the hardware.

## How they behave

- **Beat Sync** matches tempo and lines the beats up, then follows the other deck's tempo. It lines up beats, not bars. After sync is turned off the tempo fader does nothing until it is moved across the current tempo.
- **Hot cues** (as rekordbox, with "Gate when paused" on): an empty pad saves the spot (nearest beat while playing).
  A full pad on a playing deck jumps there and keeps playing, landing at the same point in the beat so the mix
  stays in time. On a stopped deck it plays only while the pad is held, then goes back to the hot cue and stops;
  press Play while holding to keep it playing. The cue point moves to that hot cue, as on a CDJ.
  Shift+pad or right-click clears it. Saved per file on this computer.
- **Pad FX** play while held. Hold two and the newest wins; let it go and the other comes back.
- **Beat FX:** Echo, Reverb, Flanger, Trans. ON/OFF: a tap turns it on and leaves it on (tap again for off);
  held for 0.4 s or more it is on only while held.
- **Smart Fader** (our own version, not rekordbox's): the crossfader also glides the tempo from A's to B's and swaps the bass around the middle.
- **Smart CFX** (our own version): turning CFX also adds echo.
- **Keyboard:** deck A: Z cue, X play, C sync, V loop, pads 1-4 and Q-R. Deck B: . cue, / play, comma sync, M loop, pads 7-0 and U-P.

## Colours (2026-12-17)

One colour per kind of action, the same everywhere: cue orange, play green, sync and Smart Fader blue, loops
yellow (buttons, beat loop pads, the loop on the waveform), beat jump teal, effects violet (pad FX, Beat FX,
Smart CFX). Each hot cue A to H has its own colour, on its pad and on its flag on the waveform. A pad held down,
on screen or on the controller, gets a white outline. The FLX4's own pad lights are unchanged (on or off only).

## Not built

Sampler, Keyboard, Key Shift and Pad FX 2 modes, loop in/out adjust, beat grid editing, key lock.

## To check on the FLX4

| # | Check | Mac | Windows |
|---|-------|-----|---------|
| 1 | Loop buttons, Beat Sync, pads and all four pad modes do what the screen shows, and light up | | |
| 2 | Smart Fader and Smart CFX buttons (their codes are guesses: 96 01 and 96 00) | | |
| 3 | Beat FX: select, < and >, level, on/off, and the 1 / 2 / 1&2 switch | | |
| 4 | Beat Sync sounds tight on Tim's own tracks, and the BPM is right | | |
| 5 | Loops and hot cues do not click | | |
| 6 | 30 minutes with effects: no dropouts | | |

Buttons the app does not know are printed in the terminal as `unknown button`.
