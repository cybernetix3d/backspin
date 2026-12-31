// The words in the help guide, and the search over them. Keep them in step with what the app does.
import { keyFor, type KeyAction } from './keys'
import { TIPS, type Tip } from './tips'

export type HelpBlock =
  | { kind: 'text'; text: string }
  | { kind: 'steps'; steps: string[] }
  | { kind: 'bullets'; items: string[] }
  /** A name and what it does. */
  | { kind: 'list'; items: [name: string, about: string][] }
  | { kind: 'table'; head: string[]; rows: string[][] }

export interface HelpSection {
  title: string
  blocks: HelpBlock[]
}
export interface HelpTopic {
  id: string
  title: string
  sections: HelpSection[]
}

const text = (t: string): HelpBlock => ({ kind: 'text', text: t })
const steps = (...s: string[]): HelpBlock => ({ kind: 'steps', steps: s })
const list = (...items: [string, string][]): HelpBlock => ({ kind: 'list', items })

const row = (name: string, action: KeyAction[1]): string[] => [
  name,
  keyFor(0, action),
  keyFor(1, action)
]

const tipSteps = (wanted: (tip: Tip) => boolean): HelpBlock => ({
  kind: 'bullets',
  items: TIPS.filter(wanted).map((t) =>
    t.keys === undefined ? t.text : `${t.text} Shortcut: ${t.keys}`
  )
})

export const HELP: readonly HelpTopic[] = [
  {
    id: 'start',
    title: 'Getting started',
    sections: [
      {
        title: 'Play your first track',
        blocks: [
          steps(
            'In the Library tab, choose Add a music folder. You can also drop a folder on the library.',
            'Double-click a track to load it on a free deck, or drag it onto a deck.',
            'Press Play on the FLX4, or X on the keyboard for deck A.',
            'Load a second track on deck B, press Beat Sync on it, then play it.',
            'Move the crossfader or the channel faders to mix from one to the other.'
          ),
          text(
            'Backspin works out BPM, key and beats in the background, so a new folder takes a while to fill in. You can play while it works.'
          )
        ]
      },
      {
        title: 'With or without the FLX4',
        blocks: [
          text(
            'Plug the DDJ-FLX4 in before or after you start Backspin. The top bar says when it is connected.'
          ),
          text(
            'Without it, use the Full decks view, the mouse and the keyboard. Drag knobs and faders to turn them, and double-click a knob, the crossfader or a tempo fader to reset it.'
          )
        ]
      },
      {
        title: 'Record a set',
        blocks: [
          text(
            'Choose WAV or MP3 beside Record, then click Record. To stop, click it twice. Recordings are saved in Backspin Recordings, in your Music folder.'
          ),
          text(
            'The recording is the master mix. A microphone plugged into the FLX4 is not in it, because the sound never reaches the computer.'
          )
        ]
      }
    ]
  },
  {
    id: 'tips',
    title: 'Quick tips',
    sections: [
      {
        title: 'Music and layout',
        blocks: [
          tipSteps((t) => t.only !== 'controller' && ['empty', 'library'].includes(t.moment))
        ]
      },
      {
        title: 'With a track on a deck',
        blocks: [tipSteps((t) => t.only !== 'controller' && t.moment === 'loaded')]
      },
      {
        title: 'Mixing two tracks',
        blocks: [tipSteps((t) => t.only !== 'controller' && t.moment === 'both')]
      },
      {
        title: 'With the FLX4',
        blocks: [tipSteps((t) => t.only === 'controller')]
      },
      {
        title: 'Tips in the app',
        blocks: [
          text(
            'These also show one at a time in the corner of the library, only while nothing is playing or recording. Untick Show tips in the app, at the bottom left of this guide, to stop them. Tick it to start them again from the first.'
          ),
          text(
            'Point at a key or knob to see what it does and its keyboard shortcut. The ? in the pad editor, Cues and Up next opens this guide at the right place.'
          )
        ]
      }
    ]
  },
  {
    id: 'views',
    title: 'Views',
    sections: [
      {
        title: 'The four views',
        blocks: [
          text('Switch at the top left, or press Ctrl (Cmd on a Mac) with 1 to 4.'),
          list(
            ['1 Performance', 'Slim decks, pads and a small mixer. Best with the FLX4.'],
            ['2 Browse', 'One line for each deck and the longest track list.'],
            ['3 Waves', 'Tall waveforms, for mixing by eye.'],
            [
              '4 Full decks',
              'Every control on screen, including the tempo faders and Beat FX selector.'
            ]
          )
        ]
      },
      {
        title: 'Change the layout',
        blocks: [
          list(
            ['Library size', 'Drag the bar above the library. Each view keeps its own size.'],
            ['Fold the library', 'Use the arrow under the library tabs.'],
            [
              'Panels',
              'In Full decks, drag the dots on a panel onto another to swap them, and drag the gaps to resize. The Panels key hides, locks and resets them.'
            ]
          )
        ]
      },
      {
        title: 'Read the waveform',
        blocks: [
          list(
            ['Colours', 'Blue is bass, orange is mids and white is highs.'],
            [
              'Lines',
              'Faint lines are beats. Red lines start each bar of 4 beats, and stronger red lines come every 16 beats.'
            ],
            [
              'Move',
              'Drag the big waveform to move through the track, like the top of the jog wheel.'
            ],
            ['Zoom', 'Use the mouse wheel over a waveform, or its + and − buttons.']
          )
        ]
      }
    ]
  },
  {
    id: 'sync',
    title: 'Tempo and sync',
    sections: [
      {
        title: 'Beat Sync and Master',
        blocks: [
          text(
            'The master deck sets the tempo. Press Beat Sync on the other deck and it matches that tempo and lines up its beats.'
          ),
          list(
            [
              'Master',
              'The first deck to play becomes master. Press Master on a deck to change it on screen.'
            ],
            [
              'Tempo fader',
              'The master’s fader moves both decks. A deck that is following ignores its own fader.'
            ],
            [
              'After sync',
              'When you turn sync off, the fader does nothing until you move it past the current tempo. This stops the speed jumping.'
            ],
            [
              'Bars',
              'Sync lines up beats, not bars. Start the track on the first beat of a bar yourself.'
            ]
          )
        ]
      },
      {
        title: 'Shift the beat grid',
        blocks: [
          text(
            'If the lines on the waveform do not sit on the kicks, or the red lines start on the wrong beat, move the grid. Loops, beat jumps and Beat Sync use the new grid straight away.'
          ),
          steps(
            'In Performance, use the Beat grid keys to the right of the waveform. In Full decks, they are beside the deck controls.',
            'Zoom in on the waveform until you can see the kicks and the lines.',
            'Lines between the kicks: press ½ beside Beat grid to move them half a beat.',
            'Red line on the wrong beat: press 1 to move the grid a whole beat. The left arrow is earlier and the right arrow is later.'
          ),
          text(
            'The keys light up when a grid has been moved. The move is kept for that track. To undo it, press the opposite arrow the same number of times.'
          ),
          text(
            'Half a beat is the smallest move. If the lines drift away from the kicks through the track, the BPM is wrong: right-click the track in the library and choose Re-analyse, then Set BPM or Tap BPM.'
          )
        ]
      },
      {
        title: 'Change the tempo',
        blocks: [
          list(
            ['Type a BPM', 'Click the BPM on a deck, type a tempo and press Enter.'],
            [
              'Tempo range',
              'Hold SHIFT and press Beat Sync on the FLX4 to step through ±6, ±10, ±16 and ±100%. On screen, click the range above the tempo fader.'
            ],
            ['Key lock', 'Keeps the key the same when the tempo changes.']
          )
        ]
      },
      {
        title: 'Quantize',
        blocks: [
          text(
            'With Quantize on, hot cues, memory cues, loops and samples land on the beat while a deck plays. Turn it off to place them exactly where you press.'
          )
        ]
      }
    ]
  },
  {
    id: 'pads',
    title: 'Pads, cues and loops',
    sections: [
      {
        title: 'Pad modes',
        blocks: [
          text(
            'Four keys choose what the pads do. Hold SHIFT for the second mode on each key. On screen, click SHIFT first, then the key.'
          ),
          {
            kind: 'table',
            head: ['Key', 'On its own', 'With SHIFT'],
            rows: [
              ['HOT CUE', 'Hot cues', 'Build'],
              ['PAD FX', 'Pad FX', 'Pad FX 2'],
              ['BEAT JUMP', 'Beat jump', 'Beat loop'],
              ['SAMPLER', 'Sampler', 'Key shift']
            ]
          },
          text('Build is in the place the FLX4 labels KEYBOARD.')
        ]
      },
      {
        title: 'Hot cues',
        blocks: [
          list(
            ['Set', 'Press an empty pad.'],
            [
              'Play',
              'Press a lit pad. A playing deck jumps there and carries on. A stopped deck plays only while you hold the pad.'
            ],
            ['Clear', 'Hold SHIFT and press the pad, or right-click it.']
          )
        ]
      },
      {
        title: 'What the other pads do',
        blocks: [
          list(
            [
              'Pad FX',
              'Echo, reverb, trans and flanger while you hold a pad. BUILD (SHIFT + HOT CUE) adds rolls, brakes, trans and echo.'
            ],
            ['Beat jump', 'Moves back or forward 1, 2, 4 or 8 beats.'],
            [
              'Beat loop',
              'Loops from a quarter of a beat to 32 beats. Press the lit pad to leave it.'
            ],
            [
              'Sampler',
              'Plays your own sounds. Press the pad to play, SHIFT and the pad to stop. Make sounds in the pad editor, or drag a track from the library onto a pad.'
            ],
            [
              'Key shift',
              'Moves the key up or down 1 to 4 semitones. Press the lit pad to put it back.'
            ]
          )
        ]
      },
      {
        title: 'Build up to a drop',
        blocks: [
          text(
            'Choose PAD FX 2 with SHIFT + PAD FX. Press a pad to arm a build-up for the next drop. It starts by itself, the deck counts down, and the effect cuts at the drop. Press the pad again to cancel.'
          ),
          text(
            'Backspin guesses where the drops are. Hold SHIFT and press any PAD FX 2 pad to mark a drop where the track is now, or to remove the one there.'
          ),
          text('You can change what each pad does. See Program a build-up, under Pad editor.')
        ]
      },
      {
        title: 'Loops',
        blocks: [
          list(
            ['4 beat / exit', 'Starts a 4 beat loop, or leaves the loop that is playing.'],
            ['In and Out', 'Set the start and end of a loop yourself.'],
            ['½X and 2X', 'Halve or double the loop.']
          )
        ]
      },
      {
        title: 'Cue and memory cues',
        blocks: [
          text(
            'With the deck stopped, Cue marks the place it is at. Hold Cue there to listen from it. While the deck plays, Cue goes back to that place and stops.'
          ),
          text(
            'Open Cues in any view to save memory cues or loops. In Full decks, MEM saves the current place or loop and the arrows move between marks.'
          )
        ]
      }
    ]
  },
  {
    id: 'pad-editor',
    title: 'Pad editor',
    sections: [
      {
        title: 'Cut a sample',
        blocks: [
          steps(
            'Right-click a track in the library and choose Cut sample. Or open Pad editor in the top bar and pick a file, the selected track or a deck. Choosing a deck starts the cut where that deck is now.',
            'Click the small waveform to go to a part of the track.',
            'Drag across the big waveform to choose the cut, up to 30 seconds. Drag an edge to trim it, or the middle to move it.',
            'Press Preview, or the space bar, to hear it.',
            'Choose one of the eight pads, type a name and press Save.'
          ),
          text(
            'Play it from any deck: choose SAMPLER and press the pad. The sample is a copy, so you can move or delete the track.'
          )
        ]
      },
      {
        title: 'Get a clean cut',
        blocks: [
          list(
            ['Snap', 'Keeps the edges on the beats. Turn it off to cut anywhere.'],
            ['Beats', 'Makes the cut exactly 1, 2, 4, 8 or 16 beats long.'],
            ['In and Out', 'Type exact times in seconds.'],
            ['− + and Fit cut', 'Zoom out, zoom in, or fill the view with the cut.'],
            ['Fade in and Fade out', 'Soften the edges. Raise them a little if you hear a click.'],
            ['Gain and Reverse', 'Make it louder or quieter, or play it backwards.'],
            [
              'Next cut',
              'Moves on by the same length and picks the next empty pad. Good for slicing up a break.'
            ],
            ['Edit pad', 'Opens a saved sample so you can change it.']
          ),
          text('Snap and Beats need a track with a beat grid.')
        ]
      },
      {
        title: 'Program a build-up',
        blocks: [
          steps(
            'Open Pad editor and choose PAD FX2, then one of the eight pads.',
            'Choose a template and how many bars it runs before the drop, from 1 to 32.',
            'Choose an effect on the left and drag its points. Left is the start and right is the drop. A lit dot marks the effects in use.',
            'Press Test build and listen for the clean beat after the drop.',
            'Press Save. Do this for each pad marked Edited, as closing the editor drops changes you have not saved.'
          ),
          text(
            'Choosing another template replaces the points you have drawn. Clear lane takes one effect out. Restore preset puts back the original, and you still need to save it.'
          ),
          text(
            'Both decks share these eight build-ups. To use one, see Build up to a drop, under Pads, cues and loops.'
          )
        ]
      },
      {
        title: 'Who hears the preview',
        blocks: [
          text(
            'With the FLX4, or another output with four channels, previews play in your headphones. On a stereo output they play on the master, so the crowd hears them too. The editor shows which one beside the Preview key.'
          ),
          text('Previews are never in a recording.')
        ]
      }
    ]
  },
  {
    id: 'mixer',
    title: 'Mixer and effects',
    sections: [
      {
        title: 'Mixer',
        blocks: [
          list(
            ['Trim', 'Sets how loud the track comes in.'],
            ['Auto gain', 'Evens out how loud tracks are when they load. Trim still works on top.'],
            ['Hi, Mid, Low', 'Turn the highs, mids and bass up or down.'],
            ['CFX', 'A filter. Turn it either way from the centre.'],
            [
              'Headphone Cue',
              'Puts that deck in your headphones so you can line it up before the crowd hears it.'
            ]
          ),
          text(
            'Headphones need the FLX4, or another output with four channels. On an ordinary stereo output you only hear the master.'
          )
        ]
      },
      {
        title: 'Beat FX',
        blocks: [
          text(
            'Echo, Reverb, Flanger and Trans, in time with the track. Choose the effect, its length in beats and the deck on the FLX4 or in Full decks.'
          ),
          text('Tap ON/OFF to leave the effect on. Hold it to use the effect only while you hold.')
        ]
      },
      {
        title: 'Smart Fader and Smart CFX',
        blocks: [
          list(
            [
              'Smart Fader',
              'The crossfader also glides the tempo from one track to the other and swaps the bass around the middle.'
            ],
            ['Smart CFX', 'Turning CFX also adds echo.']
          ),
          text('These are Backspin’s own versions, so they do not sound the same as rekordbox’s.')
        ]
      }
    ]
  },
  {
    id: 'library',
    title: 'Library',
    sections: [
      {
        title: 'Up next and continuous play',
        blocks: [
          steps(
            'Pick tracks and press N to queue them, or Shift+N to put them first. On the FLX4, hold Shift and press the browse knob to queue your selection.',
            'Open Up next to reorder tracks with the arrows. + List adds the current filtered list in order. Each track appears once.',
            'Choose deck A or B, then switch on Continuous play. If that deck is stopped, Play starts the first queued track immediately and replaces anything paused on that deck.',
            'When the track ends, the next file plays from the beginning on that deck. There is no blend between them; use Auto mix for that. Pausing and cueing keep your place. The last track plays to the end and stops.'
          ),
          text(
            'Closing the panel leaves playback alone. Switching decks turns continuous play off. The queue is saved between sessions and automatic playback starts off.'
          ),
          text(
            'Suggestions follow the last track in the queue or the selected deck. They favour compatible keys and nearby tempos in your filtered list, including half and double time. Loaded, queued and recently played tracks are excluded.'
          )
        ]
      },
      {
        title: 'Auto mix',
        blocks: [
          text(
            'Auto mix plays Up next for you. It swaps between decks A and B, matches the tempo, lines up the beats and blends each track into the next.'
          ),
          steps(
            'Add tracks to Up next and open it.',
            'Press Auto mix. It joins the deck that is playing, or starts the first track in the list if nothing is.',
            'Watch the top bar in any view. It shows what is happening, the time to the next blend and, when there is room, the next track.',
            'Press Auto mix again to turn it off. A blend that has started is finished first. When the list runs out, the last track plays to its end and auto mix turns off.'
          ),
          list(
            [
              'Where it blends',
              'From Mix out on the old track and Mix in on the new one, moved to the nearest phrase or bar that fits. To change a blend, move those cues. Tracks without them get the same suggestions as Auto cues, which often means blends of about a minute.'
            ],
            [
              'Sound',
              'The crossfader moves across and the bass swaps around the middle. Afterwards the new track eases back to its own tempo.'
            ],
            [
              'When beats cannot be matched',
              'Tracks without a beat grid, or more than 10% apart in tempo, get a plain fade of up to 8 seconds at the end. Half and double time count as close.'
            ],
            ['Files that will not load', 'They are skipped, and Up next says which one.']
          ),
          text(
            'You can step in at any time. Move the crossfader or a channel fader during a blend and the mix is yours. Auto mix carries on once one deck has played alone for 8 seconds. Knobs, effects and scratching do not stop it.'
          ),
          text(
            'The FLX4’s own crossfader cannot move by itself, so the one on screen shows where the mix is. Move the real one a little to take it back.'
          ),
          text(
            'Pausing the only deck playing makes auto mix wait until you press Play. A loop holds the next blend until you leave it. A track you load on the free deck plays next. Continuous play and Auto mix cannot be on together.'
          )
        ]
      },
      {
        title: 'Auto cues and track prep',
        blocks: [
          text(
            'Switch on Auto cues before adding music or re-analysing tracks. To prepare existing tracks without changing their BPM, select them, right-click and choose Generate mix cues. Locked tracks are skipped.'
          ),
          list(
            ['A · Mix in', 'Start on the first percussion hit, even if the kick comes later.'],
            [
              'B · Fully in',
              'Finish the blend after 32 bars, or 64 bars on tracks over six minutes.'
            ],
            [
              'C · Mix out',
              'Bring in the next track on a phrase with about 60–90 seconds of music left. Backspin aims for 32 or 48 bars.'
            ],
            ['D · Fully out', 'Finish fading out by the last playable downbeat.']
          ),
          text(
            'Short edits use shorter blends. Without a reliable grid, Backspin estimates timings from the sound and duration. Open Cues to review or edit the suggestions.'
          ),
          text(
            'Auto cues fills empty pads only. To retime an older automatic set, choose Generate mix cues and then Update matching sets. All four original names, colours and times must match. Imported sets are protected.'
          ),
          text(
            'In Performance the countdown on the left shows the next hot cue at your current speed. It assumes uninterrupted playback.'
          )
        ]
      },
      {
        title: 'Genres and groups',
        blocks: [
          text(
            'Select one track or several with Ctrl, Cmd or Shift. Right-click and choose Genre or Groups. Use groups for set roles such as warm-up and peak time. These edits stay in Backspin and leave the files alone.'
          ),
          text(
            'Filter by one or more genres and groups. Tracks can match any selected genre and any selected group. Combine those filters with search, key, tempo, rating or colour.'
          )
        ]
      },
      {
        title: 'Add and find music',
        blocks: [
          list(
            [
              'File types',
              'MP3, FLAC, WAV, M4A and AAC, up to 30 minutes long. AIFF is not supported.'
            ],
            ['New files', 'Choose Check for new music after adding files to a folder.'],
            ['Search', 'Press Ctrl+F (Cmd+F on a Mac).'],
            [
              'Columns',
              'Right-click any track heading or click the columns icon beside Title. Tick the fields to show. Restore default columns returns to the automatic layout.'
            ],
            [
              'Select all',
              'Ctrl+A (Cmd+A on a Mac) selects all tracks in the filtered list. Right-click the selection to re-analyse or generate mix cues.'
            ],
            ['Filters', 'Narrow the list by genre, groups, key, BPM, stars and colour.'],
            [
              'Keys',
              'A key that fills with colour mixes well with the deck whose letter it shows. Treat keys as a hint, not exact.'
            ],
            ['Blue tracks', 'Already played in the last 12 hours.']
          )
        ]
      },
      {
        title: 'Right-click a track',
        blocks: [
          text(
            'Load it, add it to a playlist, rate or colour it, fix its BPM, or lock its analysis so it is not changed.'
          ),
          text(
            'Remove from library leaves the file where it is. Delete file moves it to the Trash or recycle bin, and asks first.'
          )
        ]
      },
      {
        title: 'Playlists',
        blocks: [
          text(
            'Choose New playlist in the Playlists tab, then drag tracks onto it. Drag tracks inside a playlist to change their order.'
          )
        ]
      },
      {
        title: 'Import from rekordbox',
        blocks: [
          steps(
            'In rekordbox, choose File, then Export Collection in xml format.',
            'In Backspin, open the rekordbox tab in the library.',
            'Choose Import from rekordbox and pick that file.'
          ),
          text(
            'This brings in playlists, hot cues, memory cues, beat grids, BPM and key. Importing again replaces the last import and leaves your own playlists alone. Tracks that are not on this computer show as Not found.'
          )
        ]
      }
    ]
  },
  {
    id: 'keyboard',
    title: 'Keyboard',
    sections: [
      {
        title: 'Deck keys',
        blocks: [
          {
            kind: 'table',
            head: ['', 'Deck A', 'Deck B'],
            rows: [
              row('Cue', 'cue'),
              row('Play or pause', 'play'),
              row('Beat Sync', 'sync'),
              row('4 beat loop, or leave it', 'loop'),
              ...Array.from({ length: 8 }, (_, i) => row(`Pad ${i + 1}`, i))
            ]
          },
          text(
            'Pads follow the pad mode that is lit. Hold Shift with a pad key to clear a hot cue. On other keyboard layouts, the keys are in the same places but may have other letters.'
          )
        ]
      },
      {
        title: 'Everything else',
        blocks: [
          {
            kind: 'table',
            head: ['', 'Keys'],
            rows: [
              ['Switch view', 'Ctrl or Cmd + 1 to 4'],
              ['Search the library', 'Ctrl or Cmd + F'],
              ['Move through tracks', '↑ ↓ Page Up Page Down'],
              ['Load the chosen track', 'Enter'],
              ['Open the track’s menu', 'Shift + F10'],
              ['Add tracks to Up next', 'N'],
              ['Put tracks first in Up next', 'Shift + N'],
              ['Select every track in the list', 'Ctrl or Cmd + A'],
              ['Preview in the pad editor', 'Space'],
              ['Open this guide', 'F1, or Ctrl or Cmd + /']
            ]
          }
        ]
      }
    ]
  },
  {
    id: 'flx4',
    title: 'DDJ-FLX4',
    sections: [
      {
        title: 'Jog wheel',
        blocks: [
          list(
            ['Top', 'Touch and turn it to scratch.'],
            [
              'Edge',
              'While playing, nudges the track faster or slower to line up the beats. While stopped, moves through the track.'
            ]
          )
        ]
      },
      {
        title: 'Browse and load',
        blocks: [
          list(
            ['Turn the browse knob', 'Moves through the track list.'],
            ['Press the browse knob', 'Goes to the Browse view, and back again.'],
            ['LOAD', 'Loads the chosen track. Stop the deck first.']
          )
        ]
      },
      {
        title: 'With SHIFT held',
        blocks: [
          list(
            ['SHIFT + CUE', 'Back to the start of the track.'],
            ['SHIFT + BEAT SYNC', 'Changes the tempo range.'],
            ['SHIFT + a pad mode key', 'Chooses the second mode on that key.'],
            ['SHIFT + a hot cue pad', 'Clears that hot cue.']
          )
        ]
      },
      {
        title: 'Good to know',
        blocks: [
          list(
            [
              'Knobs that look dim',
              'The FLX4 does not say where its knobs are, so Backspin shows the last known place until you move each one.'
            ],
            [
              'Level knobs',
              'Master, headphone and microphone level work inside the FLX4. Backspin can show them but not change them.'
            ]
          )
        ]
      }
    ]
  },
  {
    id: 'problems',
    title: 'Fixing problems',
    sections: [
      {
        title: 'There is no sound',
        blocks: [
          steps(
            'Click the sound output in the top bar and check which one is chosen. Automatic uses the FLX4 when it is plugged in.',
            'Check the channel fader, the crossfader and Trim.',
            'On the FLX4, check the Master Level knob.'
          )
        ]
      },
      {
        title: 'The controller is not found',
        blocks: [
          text(
            'Unplug the FLX4 and plug it straight into the computer, not through a hub. Close rekordbox or any other DJ app that may be using it. If it still does not show, start Backspin again.'
          )
        ]
      },
      {
        title: 'A track will not sync',
        blocks: [
          text(
            'Both decks need a track with a steady beat. If Backspin finds no beat, right-click the track in the library, choose Re-analyse and try Tap BPM.'
          ),
          text(
            'If it syncs but sounds off, its beat grid may be in the wrong place. See Shift the beat grid, under Tempo and sync.'
          )
        ]
      },
      {
        title: 'A track will not load',
        blocks: [
          text(
            'Stop the deck first: Backspin will not load over a playing track. It also cannot load AIFF files or tracks longer than 30 minutes.'
          )
        ]
      },
      {
        title: 'The sound drops out',
        blocks: [
          text(
            'The top bar counts sound dropouts. Close other heavy apps, and plug a laptop into power.'
          )
        ]
      },
      {
        title: 'A Mac says Backspin is damaged',
        blocks: [
          text(
            'Backspin is not signed with Apple, so a copy that was downloaded can be blocked. The file is not necessarily broken. Only go on if you trust where it came from: move Backspin to Applications, then run this in Terminal.'
          ),
          text('xattr -dr com.apple.quarantine /Applications/Backspin.app')
        ]
      }
    ]
  }
]

const wordsOf = (block: HelpBlock): string => {
  switch (block.kind) {
    case 'text':
      return block.text
    case 'steps':
      return block.steps.join(' ')
    case 'bullets':
      return block.items.join(' ')
    case 'list':
      return block.items.flat().join(' ')
    case 'table':
      return [...block.head, ...block.rows.flat()].join(' ')
  }
}

/** The topics with only the sections that have every word searched for, in any order. */
export function searchHelp(query: string): HelpTopic[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...HELP]
  return HELP.flatMap((topic) => {
    const sections = topic.sections.filter((s) => {
      const all = [topic.title, s.title, ...s.blocks.map(wordsOf)].join(' ').toLowerCase()
      return words.every((w) => all.includes(w))
    })
    return sections.length === 0 ? [] : [{ ...topic, sections }]
  })
}
