# Phase 1 acceptance: decks on the hardware

Run on the Windows PC with the DDJ-FLX4 plugged in. Build first with `npm run build`, start with `npm start`.
Fill in Pass or Fail and a note for each line.

| # | Check | Result |
|---|-------|--------|
| 1 | App opens and is usable within 2 seconds | |
| 2 | Top bar says "DDJ-FLX4 connected" and "Direct audio" with a figure near 13 ms | |
| 3 | Load a 6-minute MP3 to each deck (controller Load buttons). Each is playable within 1.5 s. Also one FLAC, one WAV, one M4A | |
| 4 | Sound comes out of the master output (speakers), and the same mix in the headphones | |
| 5 | Play, pause and cue behave as on rekordbox on both decks. Play and cue lights match | |
| 6 | Tempo fader: speed and pitch change together, readout shows the percentage, no jump on first touch. **Pushing the fader away from you slows down** | |
| 7 | Jog edge nudges a playing deck and lets go cleanly | |
| 8 | Jog top scratches and feels immediate. **One full turn moves about 1.8 seconds** (if not, note roughly how far) | |
| 9 | Jog steps through a paused track | |
| 10 | Both waveforms stay smooth with both decks playing | |
| 11 | Load a corrupt file, and a file over 30 minutes, while the other deck plays: correct notice, no glitch | |
| 12 | Press Load on a playing deck: refused with a notice | |
| 13 | Unplug the FLX4 while playing, plug it back: "Controller disconnected" shows and clears, control and sound return without restarting | |
| 14 | Start the app with the FLX4 unplugged: it plays through the computer speakers; plug the FLX4 in and sound moves to it | |
| 15 | Leave both decks playing for 30 minutes: no dropouts | |

Lines 6 and 8 settle two values taken from the Mixxx mapping that have not been measured on this unit
(`TEMPO_ZERO_IS_FAST` and `JOG_TICKS_PER_REV` in `src/controller/flx4.ts`).

## Checked without the controller (2026-12-14)

- 62 automated tests pass; type check and production build pass.
- Self-test in the built app, native output on the default Windows device: track loaded in 211 ms, played 1.48 s of audio in 1.5 s, load onto the playing deck refused with the notice.
- Same self-test on the browser-audio fallback (the path the Mac will use first): passed.
