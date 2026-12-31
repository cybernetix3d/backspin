# Backspin user guide

This is the same text as Help in the app (F1). It is written out from `src/renderer/src/helpText.ts`, so do not edit it here.

## Getting started

### Play your first track

1. In the Library tab, choose Add a music folder. You can also drop a folder on the library.
2. Double-click a track to load it on a free deck, or drag it onto a deck.
3. Press Play on the FLX4, or X on the keyboard for deck A.
4. Load a second track on deck B, press Beat Sync on it, then play it.
5. Move the crossfader or the channel faders to mix from one to the other.

Backspin works out BPM, key and beats in the background, so a new folder takes a while to fill in. You can play while it works.

### With or without the FLX4

Plug the DDJ-FLX4 in before or after you start Backspin. The top bar says when it is connected.

Without it, use the Full decks view, the mouse and the keyboard. Drag knobs and faders to turn them, and double-click a knob, the crossfader or a tempo fader to reset it.

### Record a set

Choose WAV or MP3 beside Record, then click Record. To stop, click it twice. Recordings are saved in Backspin Recordings, in your Music folder.

The recording is the master mix. A microphone plugged into the FLX4 is not in it, because the sound never reaches the computer.

## Quick tips

### Music and layout

- Drop a music folder on the library to add it. Your files stay where they are.
- Coming from rekordbox? Its tab on the left brings in your playlists, cues and beat grids.
- Double-click a track to load it on a free deck, or drag it onto the deck you want. Shortcut: Enter
- Need more room for tracks? The Browse view shrinks each deck to one line. Shortcut: Ctrl or Cmd + 2
- Right-click a track to rate it, colour it, fix its BPM or cut a sample from it. Shortcut: Shift + F10
- Select a few tracks and add them to Up next to line up your set. Shortcut: N
- Want the set to run itself? Press Auto mix in Up next to beat match and blend the list.
- Drag the bar above the library to make it bigger or smaller. Each view remembers its size.

### With a track on a deck

- No controller? Play from the keyboard. Deck A is on the left, deck B on the right. Shortcut: X on A and / on B
- Press an empty hot cue pad to mark a place. Press it again to jump back there.
- Open Cues on a deck for suggested places to mix in and out.
- Lines not on the kicks? Move them with the Beat grid keys. It is kept for that track.
- Use the mouse wheel over a waveform to zoom both decks.
- Looking for the next track? Keys filled with colour in the library mix well with this deck.

### Mixing two tracks

- Press Sync on the deck you are bringing in. It matches the tempo and lines up the beats. Shortcut: C on A and , on B
- SHIFT and PAD FX turn the pads into build-ups. Press one and it cuts on the next drop.
- Make your own samples and build-ups in the Pad editor, in the top bar.

### With the FLX4

- Turn the browse knob to pick a track and press LOAD. Press the knob for the Browse view.
- Hold SHIFT and press a pad mode key for its second set of pads.

### Tips in the app

These also show one at a time in the corner of the library, only while nothing is playing or recording. Untick Show tips in the app, at the bottom left of this guide, to stop them. Tick it to start them again from the first.

Point at a key or knob to see what it does and its keyboard shortcut. The ? in the pad editor, Cues and Up next opens this guide at the right place.

## Views

### The four views

Switch at the top left, or press Ctrl (Cmd on a Mac) with 1 to 4.

- **1 Performance:** Slim decks, pads and a small mixer. Best with the FLX4.
- **2 Browse:** One line for each deck and the longest track list.
- **3 Waves:** Tall waveforms, for mixing by eye.
- **4 Full decks:** Every control on screen, including the tempo faders and Beat FX selector.

### Change the layout

- **Library size:** Drag the bar above the library. Each view keeps its own size.
- **Fold the library:** Use the arrow under the library tabs.
- **Panels:** In Full decks, drag the dots on a panel onto another to swap them, and drag the gaps to resize. The Panels key hides, locks and resets them.

### Read the waveform

- **Colours:** Blue is bass, orange is mids and white is highs.
- **Lines:** Faint lines are beats. Red lines start each bar of 4 beats, and stronger red lines come every 16 beats.
- **Move:** Drag the big waveform to move through the track, like the top of the jog wheel.
- **Zoom:** Use the mouse wheel over a waveform, or its + and − buttons.

## Tempo and sync

### Beat Sync and Master

The master deck sets the tempo. Press Beat Sync on the other deck and it matches that tempo and lines up its beats.

- **Master:** The first deck to play becomes master. Press Master on a deck to change it on screen.
- **Tempo fader:** The master’s fader moves both decks. A deck that is following ignores its own fader.
- **After sync:** When you turn sync off, the fader does nothing until you move it past the current tempo. This stops the speed jumping.
- **Bars:** Sync lines up beats, not bars. Start the track on the first beat of a bar yourself.

### Shift the beat grid

If the lines on the waveform do not sit on the kicks, or the red lines start on the wrong beat, move the grid. Loops, beat jumps and Beat Sync use the new grid straight away.

1. In Performance, use the Beat grid keys to the right of the waveform. In Full decks, they are beside the deck controls.
2. Zoom in on the waveform until you can see the kicks and the lines.
3. Lines between the kicks: press ½ beside Beat grid to move them half a beat.
4. Red line on the wrong beat: press 1 to move the grid a whole beat. The left arrow is earlier and the right arrow is later.

The keys light up when a grid has been moved. The move is kept for that track. To undo it, press the opposite arrow the same number of times.

Half a beat is the smallest move. If the lines drift away from the kicks through the track, the BPM is wrong: right-click the track in the library and choose Re-analyse, then Set BPM or Tap BPM.

### Change the tempo

- **Type a BPM:** Click the BPM on a deck, type a tempo and press Enter.
- **Tempo range:** Hold SHIFT and press Beat Sync on the FLX4 to step through ±6, ±10, ±16 and ±100%. On screen, click the range above the tempo fader.
- **Key lock:** Keeps the key the same when the tempo changes.

### Quantize

With Quantize on, hot cues, memory cues, loops and samples land on the beat while a deck plays. Turn it off to place them exactly where you press.

## Pads, cues and loops

### Pad modes

Four keys choose what the pads do. Hold SHIFT for the second mode on each key. On screen, click SHIFT first, then the key.

| Key | On its own | With SHIFT |
| --- | --- | --- |
| HOT CUE | Hot cues | Build |
| PAD FX | Pad FX | Pad FX 2 |
| BEAT JUMP | Beat jump | Beat loop |
| SAMPLER | Sampler | Key shift |

Build is in the place the FLX4 labels KEYBOARD.

### Hot cues

- **Set:** Press an empty pad.
- **Play:** Press a lit pad. A playing deck jumps there and carries on. A stopped deck plays only while you hold the pad.
- **Clear:** Hold SHIFT and press the pad, or right-click it.

### What the other pads do

- **Pad FX:** Echo, reverb, trans and flanger while you hold a pad. BUILD (SHIFT + HOT CUE) adds rolls, brakes, trans and echo.
- **Beat jump:** Moves back or forward 1, 2, 4 or 8 beats.
- **Beat loop:** Loops from a quarter of a beat to 32 beats. Press the lit pad to leave it.
- **Sampler:** Plays your own sounds. Press the pad to play, SHIFT and the pad to stop. Make sounds in the pad editor, or drag a track from the library onto a pad.
- **Key shift:** Moves the key up or down 1 to 4 semitones. Press the lit pad to put it back.

### Build up to a drop

Choose PAD FX 2 with SHIFT + PAD FX. Press a pad to arm a build-up for the next drop. It starts by itself, the deck counts down, and the effect cuts at the drop. Press the pad again to cancel.

Backspin guesses where the drops are. Hold SHIFT and press any PAD FX 2 pad to mark a drop where the track is now, or to remove the one there.

You can change what each pad does. See Program a build-up, under Pad editor.

### Loops

- **4 beat / exit:** Starts a 4 beat loop, or leaves the loop that is playing.
- **In and Out:** Set the start and end of a loop yourself.
- **½X and 2X:** Halve or double the loop.

### Cue and memory cues

With the deck stopped, Cue marks the place it is at. Hold Cue there to listen from it. While the deck plays, Cue goes back to that place and stops.

Open Cues in any view to save memory cues or loops. In Full decks, MEM saves the current place or loop and the arrows move between marks.

## Pad editor

### Cut a sample

1. Right-click a track in the library and choose Cut sample. Or open Pad editor in the top bar and pick a file, the selected track or a deck. Choosing a deck starts the cut where that deck is now.
2. Click the small waveform to go to a part of the track.
3. Drag across the big waveform to choose the cut, up to 30 seconds. Drag an edge to trim it, or the middle to move it.
4. Press Preview, or the space bar, to hear it.
5. Choose one of the eight pads, type a name and press Save.

Play it from any deck: choose SAMPLER and press the pad. The sample is a copy, so you can move or delete the track.

### Get a clean cut

- **Snap:** Keeps the edges on the beats. Turn it off to cut anywhere.
- **Beats:** Makes the cut exactly 1, 2, 4, 8 or 16 beats long.
- **In and Out:** Type exact times in seconds.
- **− + and Fit cut:** Zoom out, zoom in, or fill the view with the cut.
- **Fade in and Fade out:** Soften the edges. Raise them a little if you hear a click.
- **Gain and Reverse:** Make it louder or quieter, or play it backwards.
- **Next cut:** Moves on by the same length and picks the next empty pad. Good for slicing up a break.
- **Edit pad:** Opens a saved sample so you can change it.

Snap and Beats need a track with a beat grid.

### Program a build-up

1. Open Pad editor and choose PAD FX2, then one of the eight pads.
2. Choose a template and how many bars it runs before the drop, from 1 to 32.
3. Choose an effect on the left and drag its points. Left is the start and right is the drop. A lit dot marks the effects in use.
4. Press Test build and listen for the clean beat after the drop.
5. Press Save. Do this for each pad marked Edited, as closing the editor drops changes you have not saved.

Choosing another template replaces the points you have drawn. Clear lane takes one effect out. Restore preset puts back the original, and you still need to save it.

Both decks share these eight build-ups. To use one, see Build up to a drop, under Pads, cues and loops.

### Who hears the preview

With the FLX4, or another output with four channels, previews play in your headphones. On a stereo output they play on the master, so the crowd hears them too. The editor shows which one beside the Preview key.

Previews are never in a recording.

## Mixer and effects

### Mixer

- **Trim:** Sets how loud the track comes in.
- **Auto gain:** Evens out how loud tracks are when they load. Trim still works on top.
- **Hi, Mid, Low:** Turn the highs, mids and bass up or down.
- **CFX:** A filter. Turn it either way from the centre.
- **Headphone Cue:** Puts that deck in your headphones so you can line it up before the crowd hears it.

Headphones need the FLX4, or another output with four channels. On an ordinary stereo output you only hear the master.

### Beat FX

Echo, Reverb, Flanger and Trans, in time with the track. Choose the effect, its length in beats and the deck on the FLX4 or in Full decks.

Tap ON/OFF to leave the effect on. Hold it to use the effect only while you hold.

### Smart Fader and Smart CFX

- **Smart Fader:** The crossfader also glides the tempo from one track to the other and swaps the bass around the middle.
- **Smart CFX:** Turning CFX also adds echo.

These are Backspin’s own versions, so they do not sound the same as rekordbox’s.

## Library

### Up next and continuous play

1. Pick tracks and press N to queue them, or Shift+N to put them first. On the FLX4, hold Shift and press the browse knob to queue your selection.
2. Open Up next to reorder tracks with the arrows. + List adds the current filtered list in order. Each track appears once.
3. Choose deck A or B, then switch on Continuous play. If that deck is stopped, Play starts the first queued track immediately and replaces anything paused on that deck.
4. When the track ends, the next file plays from the beginning on that deck. There is no blend between them; use Auto mix for that. Pausing and cueing keep your place. The last track plays to the end and stops.

Closing the panel leaves playback alone. Switching decks turns continuous play off. The queue is saved between sessions and automatic playback starts off.

Suggestions follow the last track in the queue or the selected deck. They favour compatible keys and nearby tempos in your filtered list, including half and double time. Loaded, queued and recently played tracks are excluded.

### Auto mix

Auto mix plays Up next for you. It swaps between decks A and B, matches the tempo, lines up the beats and blends each track into the next.

1. Add tracks to Up next and open it.
2. Press Auto mix. It joins the deck that is playing, or starts the first track in the list if nothing is.
3. Watch the top bar in any view. It shows what is happening, the time to the next blend and, when there is room, the next track.
4. Press Auto mix again to turn it off. A blend that has started is finished first. When the list runs out, the last track plays to its end and auto mix turns off.

- **Where it blends:** From Mix out on the old track and Mix in on the new one, moved to the nearest phrase or bar that fits. To change a blend, move those cues. Tracks without them get the same suggestions as Auto cues, which often means blends of about a minute.
- **Sound:** The crossfader moves across and the bass swaps around the middle. Afterwards the new track eases back to its own tempo.
- **When beats cannot be matched:** Tracks without a beat grid, or more than 10% apart in tempo, get a plain fade of up to 8 seconds at the end. Half and double time count as close.
- **Files that will not load:** They are skipped, and Up next says which one.

You can step in at any time. Move the crossfader or a channel fader during a blend and the mix is yours. Auto mix carries on once one deck has played alone for 8 seconds. Knobs, effects and scratching do not stop it.

The FLX4’s own crossfader cannot move by itself, so the one on screen shows where the mix is. Move the real one a little to take it back.

Pausing the only deck playing makes auto mix wait until you press Play. A loop holds the next blend until you leave it. A track you load on the free deck plays next. Continuous play and Auto mix cannot be on together.

### Auto cues and track prep

Switch on Auto cues before adding music or re-analysing tracks. To prepare existing tracks without changing their BPM, select them, right-click and choose Generate mix cues. Locked tracks are skipped.

- **A · Mix in:** Start on the first percussion hit, even if the kick comes later.
- **B · Fully in:** Finish the blend after 32 bars, or 64 bars on tracks over six minutes.
- **C · Mix out:** Bring in the next track on a phrase with about 60–90 seconds of music left. Backspin aims for 32 or 48 bars.
- **D · Fully out:** Finish fading out by the last playable downbeat.

Short edits use shorter blends. Without a reliable grid, Backspin estimates timings from the sound and duration. Open Cues to review or edit the suggestions.

Auto cues fills empty pads only. To retime an older automatic set, choose Generate mix cues and then Update matching sets. All four original names, colours and times must match. Imported sets are protected.

In Performance the countdown on the left shows the next hot cue at your current speed. It assumes uninterrupted playback.

### Genres and groups

Select one track or several with Ctrl, Cmd or Shift. Right-click and choose Genre or Groups. Use groups for set roles such as warm-up and peak time. These edits stay in Backspin and leave the files alone.

Filter by one or more genres and groups. Tracks can match any selected genre and any selected group. Combine those filters with search, key, tempo, rating or colour.

### Add and find music

- **File types:** MP3, FLAC, WAV, M4A and AAC, up to 30 minutes long. AIFF is not supported.
- **New files:** Choose Check for new music after adding files to a folder.
- **Search:** Press Ctrl+F (Cmd+F on a Mac).
- **Columns:** Right-click any track heading or click the columns icon beside Title. Tick the fields to show. Restore default columns returns to the automatic layout.
- **Select all:** Ctrl+A (Cmd+A on a Mac) selects all tracks in the filtered list. Right-click the selection to re-analyse or generate mix cues.
- **Filters:** Narrow the list by genre, groups, key, BPM, stars and colour.
- **Keys:** A key that fills with colour mixes well with the deck whose letter it shows. Treat keys as a hint, not exact.
- **Blue tracks:** Already played in the last 12 hours.

### Right-click a track

Load it, add it to a playlist, rate or colour it, fix its BPM, or lock its analysis so it is not changed.

Remove from library leaves the file where it is. Delete file moves it to the Trash or recycle bin, and asks first.

### Playlists

Choose New playlist in the Playlists tab, then drag tracks onto it. Drag tracks inside a playlist to change their order.

### Import from rekordbox

1. In rekordbox, choose File, then Export Collection in xml format.
2. In Backspin, open the rekordbox tab in the library.
3. Choose Import from rekordbox and pick that file.

This brings in playlists, hot cues, memory cues, beat grids, BPM and key. Importing again replaces the last import and leaves your own playlists alone. Tracks that are not on this computer show as Not found.

## Keyboard

### Deck keys

|  | Deck A | Deck B |
| --- | --- | --- |
| Cue | Z | . |
| Play or pause | X | / |
| Beat Sync | C | , |
| 4 beat loop, or leave it | V | M |
| Pad 1 | 1 | 7 |
| Pad 2 | 2 | 8 |
| Pad 3 | 3 | 9 |
| Pad 4 | 4 | 0 |
| Pad 5 | Q | U |
| Pad 6 | W | I |
| Pad 7 | E | O |
| Pad 8 | R | P |

Pads follow the pad mode that is lit. Hold Shift with a pad key to clear a hot cue. On other keyboard layouts, the keys are in the same places but may have other letters.

### Everything else

|  | Keys |
| --- | --- |
| Switch view | Ctrl or Cmd + 1 to 4 |
| Search the library | Ctrl or Cmd + F |
| Move through tracks | ↑ ↓ Page Up Page Down |
| Load the chosen track | Enter |
| Open the track’s menu | Shift + F10 |
| Add tracks to Up next | N |
| Put tracks first in Up next | Shift + N |
| Select every track in the list | Ctrl or Cmd + A |
| Preview in the pad editor | Space |
| Open this guide | F1, or Ctrl or Cmd + / |

## DDJ-FLX4

### Jog wheel

- **Top:** Touch and turn it to scratch.
- **Edge:** While playing, nudges the track faster or slower to line up the beats. While stopped, moves through the track.

### Browse and load

- **Turn the browse knob:** Moves through the track list.
- **Press the browse knob:** Goes to the Browse view, and back again.
- **LOAD:** Loads the chosen track. Stop the deck first.

### With SHIFT held

- **SHIFT + CUE:** Back to the start of the track.
- **SHIFT + BEAT SYNC:** Changes the tempo range.
- **SHIFT + a pad mode key:** Chooses the second mode on that key.
- **SHIFT + a hot cue pad:** Clears that hot cue.

### Good to know

- **Knobs that look dim:** The FLX4 does not say where its knobs are, so Backspin shows the last known place until you move each one.
- **Level knobs:** Master, headphone and microphone level work inside the FLX4. Backspin can show them but not change them.

## Fixing problems

### There is no sound

1. Click the sound output in the top bar and check which one is chosen. Automatic uses the FLX4 when it is plugged in.
2. Check the channel fader, the crossfader and Trim.
3. On the FLX4, check the Master Level knob.

### The controller is not found

Unplug the FLX4 and plug it straight into the computer, not through a hub. Close rekordbox or any other DJ app that may be using it. If it still does not show, start Backspin again.

### A track will not sync

Both decks need a track with a steady beat. If Backspin finds no beat, right-click the track in the library, choose Re-analyse and try Tap BPM.

If it syncs but sounds off, its beat grid may be in the wrong place. See Shift the beat grid, under Tempo and sync.

### A track will not load

Stop the deck first: Backspin will not load over a playing track. It also cannot load AIFF files or tracks longer than 30 minutes.

### The sound drops out

The top bar counts sound dropouts. Close other heavy apps, and plug a laptop into power.

### A Mac says Backspin is damaged

Backspin is not signed with Apple, so a copy that was downloaded can be blocked. The file is not necessarily broken. Only go on if you trust where it came from: move Backspin to Applications, then run this in Terminal.

```
xattr -dr com.apple.quarantine /Applications/Backspin.app
```
