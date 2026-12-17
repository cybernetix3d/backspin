# Build-ups into drops: design

Written 2026-12-17 with Tim. Status: draft, waiting for Tim's approval.

## Why

Tim wants to build tension into a track's drop live, from the FLX4, and have it land exactly on the drop.
He can't see 8 bars ahead while mixing, so he can't time the press himself. rekordbox makes this hard;
Backspin should make it one press.

## What it is

A new pad mode, **BUILD**. Each pad holds a build: a set of effects that rise together over several bars
and cut dead on the drop. You **arm** a build at any time. It waits, starts by itself exactly the right
number of bars before the next drop, and lands on it. Both decks have it, the same way.

## Goals

- One press, any time before a drop, on either deck, and the build lands on the drop's first beat to the sample.
- Works on the fly with no preparation, because the app finds likely drops itself.
- Tim can correct or add a drop by hand when the guess is wrong, quickly, from the FLX4.
- Everything is visible: where the next drop is, that a build is armed, how many bars are left.
- Stays in time when the tempo fader, Beat Sync or nudging changes the deck's speed.

## Not now (non-goals)

- Two-deck transitions (building on one deck and dropping the other). The engine part is built so this can
  follow later.
- Editing or drawing your own builds on screen. Builds are stored as data so this can follow later.
- Echo out, brake, spin-back and other endings.
- Editable Pad FX, the Beat FX popup and extra beat lengths. Agreed as the next job after this one.

## Must not happen (anti-goals)

- A build that lands off the drop, even slightly. That is worse than no build.
- Echo or reverb tails ringing over the drop.
- A press that makes something happen right away when Tim expected it to wait, or the other way round.
- Touching the mixer: the build never moves the EQ, filter, faders or Beat FX that Tim has set.

## How it's used

### On the FLX4

- **Shift + PAD FX** switches a deck's pads to BUILD. (This is Pad FX 2 on the hardware, unused until now.)
- **Pad, once:** arms that build for the next drop ahead of the playhead. The pad blinks while armed and
  lights solid while the build plays.
- **The armed pad, again:** cancels. If the build has already started, it backs off over one beat instead of
  stopping dead.
- **Another pad while one is armed:** swaps to that build, same drop. A build already playing fades out over
  2.5 ms first.
- **Shift + any BUILD pad:** marks a drop at the beat nearest the playhead. On an existing drop flag
  (within half a bar), found or marked, it removes it instead, and the removal is remembered for that track.
  This works while previewing in the headphones, on a paused deck, or live. If the armed build's drop is
  removed, the build moves to another drop within 4 bars of it (at least half a bar ahead), or backs off.

### The pads

| Pad | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| Top row, 8 bars | Build | Riser | Roll | Wash |
| Bottom row, 16 bars | Build | Riser | Roll | Wash |

- **Build:** echo shortens from 1 beat to 1/2 to 1/4, a high-pass filter thins out the bass, reverb swells.
- **Riser:** a white-noise sweep rising in pitch and level, with the high-pass filter opening.
- **Roll:** the last beat repeats, the repeat getting shorter (1, 1/2, 1/4, 1/8 beat) as the drop nears.
- **Wash:** reverb swells and the bass drains away, so the drop hits with full bass.

### On screen

- The on-screen pads get the BUILD mode too, with an on-screen Shift that already exists.
- **Drop flags** on both waveforms (the zoomed one and the overview): an outlined flag for a found drop,
  a solid one for a drop Tim marked.
- **Armed:** the target flag pulses, and the bars from where the build will start to the drop are shaded.
- **Deck strip:** "BUILD 8 · starts in 6 bars", then "BUILD · 3 bars", counting down.
- **No drop ahead:** the pad press shows a short notice, "No drop ahead", and nothing is armed.

## Where the drop is

The target is the first drop at or after the playhead that is at least half a bar away. Candidates come
from two places.

1. **Marked drops** (Tim's). Saved per track, like hot cues. They always win: a marked drop within 4 bars of
   a found one replaces it.
2. **Found drops.** Worked out when a track loads, from the bass band of the waveform and the beat grid
   that the analysis already makes. A beat is a drop when:
   - the bass in the 8 bars after it is strong, at least the track's typical loud bass level, and
   - the bass in the 4 bars before it is much weaker, under about a third of the bass after.
   - The first beat that passes can be off the real drop. It can be early, because a beat before the drop
     still has a quiet enough stretch before it; before a drop much louder than the rest of the track, up
     to 8 bars early, since its 8 bars after are loud enough once the drop is inside them. It can be a beat
     late, because the drop's first beat is a little softer and leaves the bass after it just under the
     loud level. So every beat from a bar before it to 8 bars after it is looked at, counting any with a quiet stretch before and at least 0.9 of the loud
     level after, and the drop is the one where the bass steps up most from the beat before it to the
     beat after it (the earliest, on a tie).
   - Two found drops are at least 31 bars apart: 32, less a bar of slack, so a drop found a beat late does
     not push the next one, 32 bars on, a beat late too.
   The exact thresholds are tuned on Tim's own music (see "Testing").

**Drops and marks sit on beats, not bar or phrase lines.** An imported grid's beats are usually right while
its bar lines can be a beat or two off the music. When drops were held to phrase starts, the found drop on
"Freak" landed 2 beats after the kick came back, and a mark could only go to the nearest bar, so the real
drop could not be marked either. A build still counts its length in bars back from the drop, so it starts
on a beat too.

A found drop Tim removed is saved as rejected (per track, next to the marks) and is not shown or used again,
even after the track is reloaded, or when a grid shift finds it again within a bar of where it was.

There is no fallback to "the next phrase" when neither exists: a build that lands on a random phrase breaks
the first anti-goal. The press shows "No drop ahead" instead, and Tim can mark one.

A track with no beat grid has no drops and no builds.

rekordbox memory cues are not used as drops: they often mark mix-in points and intros rather than drops.

## Timing

- A build is a length in bars, ending at the drop. An 8-bar build starts 8 bars before the drop.
- Armed with less time left than the build's length, it starts at once, joining part-way through, so the
  sound reaching the drop is the same. (For example, armed 5 bars out, an 8-bar build starts at its 3-bar
  point.)
- Build progress is worked out from the deck's position in the track, not from the clock. So tempo changes,
  sync and nudging keep it in time with no extra work.
- At the drop's first sample, every effect in the build stops and its echo and reverb memory is cleared,
  over 2 to 3 ms so nothing clicks.
- The same moment also clears the echo and reverb tails held in the deck's own Beat FX and Pad FX
  (`DeckEffects`), without changing their settings. If Tim's Beat FX is still on, it carries on from the drop
  with fresh sound, but nothing from before the drop rings over it.

What happens when the position jumps:

- **Hot cue, beat jump or seek forward past the drop:** the build is cancelled (faded over 2.5 ms if it was
  heard). Only a drop played into clears the tails of Tim's own Beat FX and Pad FX; a jump leaves them.
- **Jump backwards** before the build's start point: it fades out over 2.5 ms and goes back to being armed for
  the same drop.
- **Loop active:** progress follows the position, so the build rises and falls back with each pass of the
  loop. If the loop ends before the drop, it simply never arrives until the loop is let go. *(Builder's
  call: refine if this sounds wrong in practice.)*
- **Pause:** the build holds where it is and carries on with play. The riser's hiss fades out over 20 ms
  while the deck is still (echo and reverb tails ring on), and a cancel backs off over a beat of real time.
- **Loading a new track on the deck:** cancels the build.

## How it's built (approach A, agreed)

The build runs **inside the audio engine**, timed against the deck's own position, so the cut is exact on
both the Mac (browser audio) and Windows (native) paths, which share `src/audio/core`.

The other way considered was **B: steering the existing effects from the screen side** with a timer. It is
quicker to build but can run a frame or more late, which breaks the "lands exactly" goal. Rejected.

### The parts

- **Recipes (`src/shared/build.ts`, new).** Each build is data: a name, a length in bars, and a few lanes,
  each a list of points from 0 (build start) to 1 (drop) for one setting: high-pass cutoff, echo beats,
  echo level, reverb level, noise level and pitch, roll length, and bass cut. Values between points are
  smoothed. This keeps "draw your own" possible later.
- **Engine command.** A new `EngineCommand`:
  `{ type: 'build'; deck; recipe; startSec; dropSec; grid }` and `{ type: 'buildOff'; deck; soft: boolean }`.
  The controller side works out `startSec` and `dropSec` in track seconds and sends them once.
- **Build effects (`src/audio/core/build.ts`, new).** One per deck, run after the deck's existing effects
  (`DeckEffects`) so Beat FX and Pad FX keep working alongside a build. Holds its own echo, reverb,
  high-pass filter, noise source and roll, so a build can run several at once (today's effects run one at a
  time). Reuse the echo and reverb code from `effects.ts` rather than copying it. New sound code needed:
  a high-pass filter (a state-variable filter), filtered white noise, and the roll (keeps the last beat of
  sound and repeats a slice of it). The bass cut for Wash is the same high-pass filter set low.
- **Drop finding (`src/audio/drops.ts`, new).** A pure function from the bass band and the grid to drop
  times in seconds. Run in `session.ts` after the grid is settled (rekordbox's grid, then the saved shift
  applied), using the bass band of the zoom waveform that the load already keeps for drawing. Run again
  whenever the grid is shifted, so found drops always sit on the current grid's beats. It is cheap: one
  pass over a few thousand numbers.
- **Drop marks.** Saved per track in the same way as hot cues and the grid shift in `session.ts`, a list of
  seconds. Quantised to the nearest beat when set, then kept as placed and shown on the nearest beat of the
  grid as it is now, so a grid shift there and back puts a mark back where it was.
- **Controller (`performance.ts`).** A new pad mode `'build'`. Arming, swapping, cancelling and marking live
  here. Works out the target drop and sends the engine command. Watches the deck state for the jump and
  load cases above.
- **FLX4 (`flx4.ts`).** The MIDI messages for Shift + PAD FX and for the pads in Pad FX 2 mode are not known
  yet. Read them from the hardware first: unknown messages are already printed in the log. Pad lights for
  blinking and solid follow the existing pad light code.
- **Screen.** BUILD mode on the drawn pads (`DeckSurface.tsx`), drop flags and the shaded build area on
  `Waveform.tsx` and the overview, and the countdown in `DeckStrip.tsx`. Colours from `tokens.css`, with
  build getting its own control-group colour like sync, loop, jump and FX. No coloured edge stripes.

## Testing

- **Unit tests:** drop finding on made-up signals (a quiet bass stretch followed by loud bass at a phrase
  start, and cases that must not count); a build's cut landing on the exact sample at several tempos; joining
  part-way; arming, swapping and cancelling; position jumps; tails silent after the drop.
- **On Tim's music:** run drop finding over his `Desktop/music` folder and list how many tracks get a drop
  and where. Tim checks a sample by ear and the thresholds are tuned from that.
- **On the FLX4:** Tim arms builds live on both decks and judges the sound and the landing. The four recipes
  will need tuning by ear; expect a round of that.

## Calls made in this doc (not discussed with Tim)

- No fallback to the next phrase when no drop is known; "No drop ahead" instead.
- rekordbox memory cues are not used as drops.
- Bottom row is the 16-bar version of the top row's four builds; pressing an armed pad again cancels.
- Build runs alongside Beat FX and Pad FX, not instead of them, and never moves the mixer.
- The loop and pause behaviour above.
- Drops are found when a track loads, not during library analysis, so nothing needs re-analysing. They are
  found again when the grid is shifted.
- Shift + pad removes found drops as well as marked ones, and the removal is remembered.
- At the drop, tails from Tim's own Beat FX and Pad FX are cleared too; their settings are left alone.

## Still to do (as of 17 December 2026)

Everything above is built and reviewed. Left open:

- **FLX4 codes (plan Task 8).** Shift + PAD FX is meant to open BUILD mode, but its MIDI codes are not known yet.
  Press it and the BUILD pads with the app running and read the `[audio] unknown button` lines in the log, then
  add the codes and the pad lights (armed pad blinks, building pad lit).
- **Tuning on real music (plan Task 9).** Listen to all eight recipes and check the found drops on a spread
  of tracks. Known things to listen for:
  - After a loud build the master limiter can leave the drop a little quieter for about 0.15 s.
  - The finder takes the beat with the biggest rise in bass. Where a drop starts with a kick alone and the
    bassline joins a beat or two later, it may pick the bassline's beat. A fix to try: the earliest beat whose
    rise is at least about half the biggest.
  - A roll crossed by a deck loop wrap can click, and a roll on a paused deck clicks a little.
  - The rose drop line is still close in colour to the red bar lines.
- **Small leftovers.** A block that ends exactly on the drop cuts on time but does not clear the Beat FX
  tails (use `<=` in `DeckBuild.run`). The same pad pressed just after a drop, before the state catches up,
  is ignored. `src/audio/core/build.ts` is large and repeats the sweep filter's maths; worth splitting later.
