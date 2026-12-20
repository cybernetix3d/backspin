// What the library's right-click menus offer, and what each choice does.
import type { MenuEntry } from './menuPlace'
import type { DialogSpec } from './LibraryDialog'
import type { PlaylistRow } from './library'
import { forgetGridShift, savedGridShift, type Session } from './session'
import { BPM_RANGES, MAX_BPM, MIN_BPM, parseBpm } from './tempo'
import { fileName, tagNames, TRACK_COLOURS, type LibraryTrack } from '../../shared/library'
import type { DeckId } from '../../shared/types'
import { hasMixLabels } from '../../audio/mixCues'

/** Asks a question in a dialog. Null means it was cancelled. */
export type Ask = (spec: DialogSpec) => Promise<string | null>

const MAC = navigator.userAgent.includes('Mac')
const BIN = MAC ? 'Trash' : 'recycle bin'

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

/** "Title", or "3 tracks". */
function naming(session: Session, paths: string[]): string {
  if (paths.length !== 1) return plural(paths.length, 'track')
  return `"${session.library.track(paths[0])?.title ?? fileName(paths[0])}"`
}

const nameCheck = (v: string): string | null => (v.trim() === '' ? 'Give it a name' : null)

function tagMenus(session: Session, ask: Ask, tracks: LibraryTrack[]): MenuEntry[] {
  const { library } = session
  const paths = tracks.map((t) => t.path)
  const edit = async (genre: boolean): Promise<void> => {
    const answer = await ask({
      kind: 'text',
      title: `${genre ? 'Set genre for' : 'Add groups to'} ${naming(session, paths)}`,
      text: genre
        ? 'Separate genres with commas. Only the Backspin library changes.'
        : 'Separate groups with commas. Each track keeps its other groups.',
      label: genre ? 'Genre' : 'Group names',
      suggestions: library.tagOptions(genre ? 'genres' : 'groups'),
      value: genre && tracks.every((t) => t.genre === tracks[0].genre) ? tracks[0].genre : '',
      ok: genre ? 'Set genre' : 'Add to groups',
      check: (value) => (tagNames([value]).length ? null : 'Enter at least one name')
    })
    if (answer !== null)
      library.tag(paths, genre ? { genre: answer } : { addGroups: tagNames([answer]) })
  }
  const groups = library.tagOptions('groups')
  return [
    {
      label: 'Genre',
      disabled: !paths.length,
      submenu: [
        { label: 'Set genre…', onSelect: () => void edit(true) },
        { label: 'No genre', onSelect: () => library.tag(paths, { genre: '' }) },
        { label: 'Use file genre', onSelect: () => library.tag(paths, { genre: null }) }
      ]
    },
    {
      label: 'Groups',
      disabled: !paths.length,
      submenu: [
        { label: 'Add groups…', onSelect: () => void edit(false) },
        {
          label: 'Clear groups',
          disabled: !tracks.some((t) => t.groups.length),
          onSelect: () => library.tag(paths, { removeGroups: null })
        },
        ...(groups.length ? (['separator'] as const) : []),
        ...groups.map((name) => {
          const all = tracks.every((t) =>
            t.groups.some((g) => g.toLowerCase() === name.toLowerCase())
          )
          return {
            label: `${all ? 'Remove from' : 'Add to'} ${name}`,
            current: all,
            onSelect: () =>
              library.tag(paths, all ? { removeGroups: [name] } : { addGroups: [name] })
          }
        })
      ]
    }
  ]
}

/** Asks for a name and makes a playlist. */
export async function newPlaylist(session: Session, ask: Ask, paths: string[] = []): Promise<void> {
  const name = await ask({
    kind: 'text',
    title: 'New playlist',
    label: 'Name',
    value: '',
    ok: 'Create',
    check: nameCheck
  })
  if (name !== null) await session.library.createPlaylist(name, paths, paths.length === 0)
}

/** The menu for one track, or for every picked track when the clicked one is among them. */
export function trackMenu(session: Session, ask: Ask, paths: string[]): MenuEntry[] {
  const { library } = session
  const view = library.view
  const clicked = paths[0]
  const tracks = paths.flatMap((p) => library.track(p) ?? [])
  const here = tracks.filter((t) => t.status !== 'missing')
  const one = paths.length === 1
  const canGrid = here.some((t) => !t.locked)
  const allLocked = here.length > 0 && here.every((t) => t.locked)
  const own = view.playlists.filter((p): p is PlaylistRow => p.own && !p.folder)
  const loadable = here.some((t) => t.path === clicked)

  const regrid = (run: () => Promise<string[]>): void => void changeGrid(session, ask, paths, run)

  return [
    ...([0, 1] as DeckId[]).map((d): MenuEntry => ({
      label: `Load to deck ${'AB'[d]}`,
      disabled: !loadable,
      onSelect: () => void session.loadPath(d, clicked)
    })),
    ...(one
      ? [{ label: 'Cut sample…', disabled: !loadable, onSelect: () => session.editSample(clicked) }]
      : []),
    { label: 'Play next', disabled: !here.length, onSelect: () => session.enqueue(paths, true) },
    { label: 'Add to Up next', disabled: !here.length, onSelect: () => session.enqueue(paths) },
    {
      label: 'Generate mix cues',
      disabled: !canGrid,
      onSelect: async () => {
        const hasSet = here.some((t) => !t.locked && hasMixLabels(session.hotCues(t.path)))
        if (!hasSet) return library.addMixCues(paths)
        const choice = await ask({
          kind: 'choose',
          title: 'Generate mix cues',
          text: 'Fill empty pads A–D, or also update complete sets that still match the old automatic timings. Edited and imported sets stay in place.',
          choices: [
            { label: 'Update matching sets', value: 'update' },
            { label: 'Empty pads only', value: 'fill' }
          ]
        })
        if (choice !== null) await library.addMixCues(paths, choice === 'update')
      }
    },
    'separator',
    {
      label: 'Add to playlist',
      submenu: [
        ...own.map((p): MenuEntry => ({
          label: p.name,
          disabled: view.playlist === p.id,
          onSelect: () => void library.addToPlaylist(p.id, paths)
        })),
        ...(own.length > 0 ? (['separator'] as MenuEntry[]) : []),
        { label: 'New playlist…', onSelect: () => void newPlaylist(session, ask, paths) }
      ]
    },
    ...(view.playlistOwn && view.playlist !== null
      ? [
          {
            label: 'Remove from this playlist',
            onSelect: () =>
              view.playlist !== null && library.removeFromPlaylist(view.playlist, paths)
          }
        ]
      : []),
    'separator',
    {
      label: 'Re-analyse',
      disabled: !canGrid,
      submenu: [
        { label: 'Normal', onSelect: () => regrid(() => library.reanalyse(paths, null)) },
        ...BPM_RANGES.map((range): MenuEntry => ({
          label: `BPM range ${range[0]}-${range[1]}`,
          onSelect: () => regrid(() => library.reanalyse(paths, range))
        })),
        'separator',
        {
          label: 'Set BPM…',
          onSelect: () =>
            void ask({
              kind: 'text',
              title: `Set the BPM of ${naming(session, paths)}`,
              text: 'The first beat stays where it is and the rest of the grid is spaced to match.',
              label: 'BPM',
              value: tracks[0]?.bpm?.toFixed(2) ?? '',
              ok: 'Set BPM',
              check: (v) =>
                parseBpm(v) === null ? `Type a BPM between ${MIN_BPM} and ${MAX_BPM}` : null
            }).then((typed) => {
              const bpm = typed === null ? null : parseBpm(typed)
              if (bpm !== null) regrid(() => library.setBpm(paths, bpm))
            })
        },
        {
          label: 'Tap BPM…',
          onSelect: () =>
            void ask({ kind: 'tap', title: `Tap the BPM of ${naming(session, paths)}` }).then(
              (tapped) => {
                const bpm = tapped === null ? null : parseBpm(tapped)
                if (bpm !== null) regrid(() => library.setBpm(paths, bpm))
              }
            )
        }
      ]
    },
    ...tagMenus(session, ask, here),
    {
      label: 'Rating',
      disabled: here.length === 0,
      submenu: [5, 4, 3, 2, 1, 0].map((n) => ({
        label: n === 0 ? 'No stars' : '★'.repeat(n) + '☆'.repeat(5 - n),
        current: here.length > 0 && here.every((t) => t.rating === n),
        onSelect: () =>
          library.tag(
            here.map((t) => t.path),
            { rating: n }
          )
      }))
    },
    {
      label: 'Colour',
      disabled: here.length === 0,
      submenu: [
        ...TRACK_COLOURS.map((c, i) => ({
          label: c.name,
          swatch: c.hex,
          current: here.length > 0 && here.every((t) => t.colour === i),
          onSelect: () =>
            library.tag(
              here.map((t) => t.path),
              { colour: i }
            )
        })),
        'separator' as const,
        {
          label: 'No colour',
          onSelect: () =>
            library.tag(
              here.map((t) => t.path),
              { colour: null }
            )
        }
      ]
    },
    {
      label: allLocked ? 'Unlock analysis' : 'Lock analysis',
      disabled: here.length === 0,
      onSelect: () =>
        library.lock(
          here.map((t) => t.path),
          !allLocked
        )
    },
    'separator',
    {
      label: MAC ? 'Show in Finder' : 'Show in Explorer',
      disabled: !loadable,
      onSelect: () => void window.api.library.show(clicked)
    },
    ...(view.anyPlayed
      ? [{ label: 'Clear played marks', onSelect: () => library.clearPlayed() }]
      : []),
    'separator',
    {
      label: 'Remove from library…',
      disabled: here.length === 0,
      onSelect: () =>
        void removeFromLibrary(
          session,
          ask,
          here.map((t) => t.path)
        )
    },
    {
      label: one ? 'Delete file…' : 'Delete files…',
      danger: true,
      disabled: here.length === 0,
      onSelect: () =>
        void deleteFiles(
          session,
          ask,
          here.map((t) => t.path)
        )
    }
  ]
}

/** The menu for a playlist in the list on the left. Null for folders of imported ones. */
export function playlistMenu(session: Session, ask: Ask, row: PlaylistRow): MenuEntry[] | null {
  const { library } = session
  if (!row.own) {
    if (row.folder) return null
    return [{ label: 'Copy as my playlist', onSelect: () => void library.copyPlaylist(row.id) }]
  }
  return [
    {
      label: 'Rename…',
      onSelect: () =>
        void ask({
          kind: 'text',
          title: 'Rename playlist',
          label: 'Name',
          value: row.name,
          ok: 'Rename',
          check: nameCheck
        }).then((name) => name !== null && library.renamePlaylist(row.id, name))
    },
    {
      label: 'Delete…',
      danger: true,
      onSelect: () =>
        void ask({
          kind: 'choose',
          title: 'Delete this playlist?',
          text: `"${row.name}" is deleted. Its tracks stay in your library.`,
          choices: [{ label: 'Delete playlist', value: 'delete', danger: true }]
        }).then((answer) => answer === 'delete' && library.deletePlaylist(row.id))
    }
  ]
}

async function removeFromLibrary(session: Session, ask: Ask, paths: string[]): Promise<void> {
  const answer = await ask({
    kind: 'choose',
    title: 'Remove from the library?',
    text:
      `${naming(session, paths)} ${paths.length === 1 ? 'leaves' : 'leave'} the library and your playlists. ` +
      `The ${paths.length === 1 ? 'file stays' : 'files stay'} where ${paths.length === 1 ? 'it is' : 'they are'}: ` +
      `add the folder again to bring ${paths.length === 1 ? 'it' : 'them'} back.`,
    choices: [{ label: 'Remove', value: 'remove', danger: true }]
  })
  if (answer === 'remove') session.library.removeTracks(paths)
}

async function deleteFiles(session: Session, ask: Ask, paths: string[]): Promise<void> {
  const names = paths.slice(0, 3).map(fileName)
  const more = paths.length - names.length
  const answer = await ask({
    kind: 'choose',
    title: `Move to the ${BIN}?`,
    text:
      `${names.join(', ')}${more > 0 ? ` and ${plural(more, 'more file')}` : ''} ` +
      `${paths.length === 1 ? 'is' : 'are'} moved to the ${BIN} and taken out of the library.`,
    choices: [{ label: `Move to the ${BIN}`, value: 'trash', danger: true }]
  })
  if (answer === 'trash') await session.library.trash(paths)
}

/**
 * Changes the grid of some tracks. A grid moved by hand is kept on top of the new one, or
 * dropped, as the user says. Decks that have one of the tracks and are stopped load it again.
 */
async function changeGrid(
  session: Session,
  ask: Ask,
  paths: string[],
  run: () => Promise<string[]>
): Promise<void> {
  const moved = paths.filter((p) => savedGridShift(p) !== 0)
  let keep = true
  if (moved.length > 0) {
    const answer = await ask({
      kind: 'choose',
      title: 'Keep your grid move?',
      text:
        `You moved the beat grid of ${moved.length === paths.length && paths.length === 1 ? 'this track' : plural(moved.length, 'track')} by hand. ` +
        'Keep that move on top of the new grid, or use the new grid as it is?',
      choices: [
        { label: 'Use the new grid', value: 'drop' },
        { label: 'Keep my move', value: 'keep' }
      ]
    })
    if (answer === null) return
    keep = answer === 'keep'
  }
  const changed = await run()
  if (!keep) for (const p of moved) if (changed.includes(p)) forgetGridShift(p)
  for (const d of [0, 1] as DeckId[]) {
    const deck = session.view.decks[d]
    const path = deck.track?.path
    if (
      path !== undefined &&
      changed.includes(path) &&
      !deck.loading &&
      !session.engine.state[d].playing
    )
      void session.loadPath(d, path)
  }
}
