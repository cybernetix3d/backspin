# Library and panels

Built 2026-12-16, at Tim's request.

## Views (2026-12-18, replaces the Controller, Library and Both tabs)

Tim, on the Mac with the controller: the on-screen decks took far too much room. After rekordbox's
Performance mode, every view has the waveforms on top, the decks under them and the library at the bottom.
Views differ in how much of the decks they draw. Cmd or Ctrl with 1 to 4 switches.

| View | Decks | For |
|---|---|---|
| **Performance** (the start) | Slim: track, overview, pads, loop keys, sync, and a small mixer with the Beat FX named | Playing on the FLX4 |
| **Browse** | One line each | The longest track list |
| **Waves** | One line each, tall waveforms | Mixing by eye |
| **Full decks** | Everything, in panels that move, hide and lock | Playing without the controller |

- The bar above the library drags to size it. Each view keeps its own size.
- The tempo fader and choosing a Beat FX on screen are only in Full decks. Beat grid keys are beside the waveforms in
  Performance too, and Cues opens in every view.
- Views and their deck size are listed in `src/renderer/src/layout.ts`, and drawn in `Stage.tsx`. Row heights
  are in `panelSizes.ts`. `mixerParts.ts` is shared by the full and the small mixer.

## Library

- It is not a view. Its tabs (**Library**, **Playlists**, **rekordbox**) run down its left side in every view.
  Clicking the open tab folds its tree away, so the list gets the full width. The arrow under them folds the whole
  library down to a row of tabs. Dragging tracks over a tab opens it.
- Add folders with the button or by dropping them on the panel. Subfolders are included. Files are only ever read.
- Titles and artists come from the file's tags, otherwise the file name is used. Kept in `library.db` (SQLite) in the app's data folder.
- Folders are checked for new, changed and deleted files at start and with "Check for new music". A folder that cannot be reached, such as an unplugged drive, keeps its tracks.
- BPM, length and a small waveform are worked out in the background, one track at a time, also while decks play. Loading a deck goes first.
- "Added" is the date the file was created on this computer.
- Loading: double-click or Enter (a free deck), the Load A and Load B buttons, or drag onto a deck.
- **FLX4:** turn the browse knob to move through the list, press it to go to the Browse view and back, LOAD loads the chosen track. If the library is folded away, turning it shows the chosen track over the waveforms.

## Not built

AIFF files, tracks over 30 minutes, writing tags back to the music files.

## To check on the FLX4

| # | Check | Mac | Windows |
|---|-------|-----|---------|
| 1 | Browse knob: one click moves one track, the right way round | | |
| 2 | Browse press goes to the Browse view, and back to the view before it | | |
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

## Import from rekordbox (2026-12-17)

- In rekordbox: File > Export Collection in xml format. In Backspin: Import from rekordbox, in the library's rekordbox tab, or drop
  the `.xml` on the library. Importing again replaces the last import. Playlists made in Backspin are not touched.
- What comes in: playlists and their folders, in rekordbox's order; hot cues A to H with their colours and names;
  memory cues; the beat grid; BPM and key. rekordbox's grid, BPM and key win over Backspin's own. Saved loops come in
  as a hot cue at the loop's start.
- Hot cues changed in Backspin win over rekordbox's for that file. A loaded track starts at its first memory cue,
  as a CDJ does.
- Files are matched by path, ignoring case and Unicode form. A file outside the added folders is added on its own and
  stays when folders are removed. A file that is not on this computer shows in its playlists as Not found and cannot
  be loaded. An export from a Mac does not match on Windows: the paths differ.
- Tracks whose tempo changes part way use Backspin's own beat finding, as the grid here is one tempo.
- Parser: `src/shared/rekordbox.ts`. Storage: `importRekordbox` in `src/main/library.ts`, tables `rb_tracks`,
  `playlists`, `playlist_tracks` and `files`. These are kept when `VERSION` is raised.
- To check by ear: rekordbox places MP3 cues and grids against its own decoder. If cues on MP3s land a little early or
  late, the decoders disagree and an offset is needed.
