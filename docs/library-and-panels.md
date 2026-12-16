# Library and panels

Built 2026-12-16, at Tim's request.

## Panels

The waveforms and a strip per deck (track, BPM, tempo, time) are always on
screen. Below them is a tab: **Controller**, **Library** or **Both** (drag the
bar between the two to resize). Cmd or Ctrl with 1, 2, 3 switches tabs.

A panel is one self-contained component. To add one, name it in
`src/renderer/src/layout.ts`, add it to a tab there, and list its component in
`Panels.tsx`.

## Library

- Add folders with the button or by dropping them on the panel. Subfolders are included. Files are only ever read.
- Titles and artists come from the file's tags, otherwise the file name is used. Kept in `library.db` (SQLite) in the app's data folder.
- Folders are checked for new, changed and deleted files at start and with "Check for new music". A folder that cannot be reached, such as an unplugged drive, keeps its tracks.
- BPM, length and a small waveform are worked out in the background, one track at a time, also while decks play. Loading a deck goes first.
- "Added" is the date the file was created on this computer.
- Loading: double-click or Enter (a free deck), the Load A and Load B buttons, or drag onto a deck.
- **FLX4:** turn the browse knob to move through the list, press it to switch between library and controller, LOAD loads the chosen track. If the library is hidden, the first turn or LOAD only brings it up.

## Not built

Playlists, editing tags, artwork, rekordbox import, AIFF files, tracks over 30 minutes.

## To check on the FLX4

| # | Check | Mac | Windows |
|---|-------|-----|---------|
| 1 | Browse knob: one click moves one track, the right way round | | |
| 2 | Browse press switches between library and controller | | |
| 3 | Both LOAD buttons load the chosen track to the right deck | | |
| 4 | Adding a big folder while mixing: no dropouts, no stutter | | |

## Look, waveforms and track details (2026-12-16)

- Colours follow the DDJ-FLX4: charcoal, white markings, one orange for anything lit, green for play. They are
  all in `tokens.css` and replace the neon of `docs/design/mockup.html`.
- Waveforms show bass (blue), mids (orange) and highs (white), after rekordbox's 3Band view. The exact shades are
  our own. See `src/audio/bands.ts`.
- Artwork, album, genre, year, file type and key are kept in `library.db`. Raise `VERSION` in
  `src/main/library.ts` when what is kept changes: folders stay, tracks are read again.
- The key comes from the file's tags if it has one, otherwise from `src/audio/key.ts`. On 150 Apple loops with known
  keys: 73 exact, 34 a neighbouring key. Treat it as a hint. The deck shows the key at the current tempo,
  as there is no key lock. Green keys in the list mix well with what is on the decks.

## Beat Sync

- Beats found on 741 of Tim's 750 tracks; the other 9 have no steady beat and say so when sync is pressed.
- While sync is on, `keepAligned` in `performance.ts` puts the beats back after a hot cue, scratch, seek, restart
  or short loop. Jog nudges are kept.
- `tests/controller/sync-audio.test.ts` runs the real engine and times the clicks that come out.
- Lines up beats, not bars. AIFF files are not read yet.
