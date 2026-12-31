# Auto mix

Tim's words: "I want you to make an auto mix feature. Like I want you to, the continuous play, but I want you to
beat match the tracks. A, B, A, B, A, B."

Auto mix plays the Up next list hands-free, swapping decks and beat matching each blend. Continuous play stays as it
is: one deck, no blend. Only one of the two can be on.

## Approaches

1. **Drive the decks from the page, through what is there (chosen).** A small state machine watches the engine's 60
   reports a second, and uses Beat Sync, the mixer and the queue as a DJ would. Beat Sync already keeps two decks
   within 2 ms, so exact timing stays with the engine. The on-screen crossfader moves, so you can see the blend.
2. Schedule blends inside the audio engine. More exact to start, but it would repeat Beat Sync there, and hide the
   blend from the mixer on screen.
3. Render the blend ahead of time. No live control, so it does not suit a DJ app.

## What it does

- **Next track:** the first in Up next is loaded on the free deck as soon as it is free. It stays first in the list
  until its blend starts, so changing the list changes what comes next. A track loaded by hand on the free deck goes
  to the front.
- **Where:** the four mix cues (Mix in, Fully in, Mix out, Fully out). The track's own cues with those names win, so
  moving one changes the mix. Otherwise they are worked out as the Cues panel does.
- **Beat match:** the new track follows the playing one's tempo. Its 16-beat phrases line up with the playing track's,
  or its bars when there is no time left for a phrase. Half and double time count as a match.
- **Blend:** the crossfader goes across over the shorter of the two cue lengths, with one deck's bass at a time.
- **After:** the old deck stops, the new one becomes master and eases to its own tempo over 32 beats, so a set does
  not stay at the first track's tempo.

## Awkward cases

| Case | What happens |
| --- | --- |
| No beat grid on either track, or more than 10% apart | An 8 second fade at the end, each at its own tempo |
| Little time left (short track, or jumped near the end) | A shorter blend in whole bars, or a short fade under 2 bars |
| Track will not load | Skipped with a note, and the next one is loaded |
| Next track not ready in time | It starts as soon as it is, without a blend |
| The playing deck is looping | No mix starts until the loop is left |
| Crossfader or channel fader moved during a blend | You have the mix. It carries on once one deck has played alone for 8 s |
| New deck stopped during a blend | Same, and the crossfader goes back to the old deck. That track is skipped |
| Old deck stopped during a blend | The blend finishes within a second |
| EQ, filter, FX, scratching, jumps during a blend | They work as normal and the blend goes on |
| Playing deck paused between blends | Auto mix waits |
| Switched off during a blend | That blend finishes, then it is off |
| List runs out | The last track plays to the end and auto mix turns off |

The FLX4's faders have no motors. The app holds its own crossfader position until the real one is moved, as it does
for positions it is unsure of. A channel fader that is down is held open for the deck coming in.

## Code

- `src/audio/mixPlan.ts`: where and how long to blend two tracks. Pure.
- `src/renderer/src/autoMix.ts`: the state machine.
- `src/controller/mixer.ts`: positions held for auto mix.
- `AutoMixSwitch.tsx`: the switch in Up next, and a chip in the top bar that shows it in every view.

Checked by `tests/audio/mixPlan.test.ts`, `tests/renderer/autoMix.test.ts` (the real engine, timing the clicks that
come out) and `scripts/check-auto-mix.mjs` (the real app).
