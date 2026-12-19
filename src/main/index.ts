import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  powerSaveBlocker,
  session,
  shell
} from 'electron'
import { existsSync } from 'fs'
import { readFile, writeFile } from 'fs/promises'
import { basename, extname, join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { parseFile } from 'music-metadata'
import { parseKey } from '../shared/key'
import type { Analysis, ImportResult, OwnGrid } from '../shared/library'
import { parseRekordboxXml } from '../shared/rekordbox'
import { AUDIO_EXTENSIONS } from '../shared/types'
import icon from '../../resources/icon.png?asset'
import { isAudioPath, Library, type Tags } from './library'
import { Recording, RECORD_FORMATS, type RecordFormat } from './recording'

const ALLOWED_PERMISSIONS = new Set(['midi', 'midiSysex', 'media', 'speaker-selection'])

// Windows and Chromium both slow down apps whose window is hidden or covered.
// For a DJ app that means crackling sound, so opt out of all of it.
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

const COVER_SIZE = 128

function smallCover(data: Uint8Array | undefined): Uint8Array | undefined {
  if (data === undefined) return undefined
  const image = nativeImage.createFromBuffer(Buffer.from(data))
  if (image.isEmpty()) return undefined
  const { width, height } = image.getSize()
  const shortest = width < height ? { width: COVER_SIZE } : { height: COVER_SIZE }
  return image.resize({ ...shortest, quality: 'good' }).toJPEG(82)
}

async function readTags(path: string): Promise<Tags> {
  const { common, format } = await parseFile(path)
  const kind = extname(path).slice(1).toUpperCase()
  // Compressed files are judged by bitrate, the others by bit depth.
  const quality = format.lossless
    ? format.bitsPerSample && `${format.bitsPerSample} bit`
    : format.bitrate && Math.round(format.bitrate / 1000)
  const key = common.key === undefined ? null : parseKey(common.key)
  return {
    title: common.title,
    artist: common.artist,
    album: common.album,
    genre: common.genres?.join(', '),
    year: common.year,
    key: key ?? undefined,
    format: quality ? `${kind} ${quality}` : kind,
    durationSec: format.duration,
    art: smallCover(common.picture?.[0]?.data)
  }
}

/** A grid sent by the window, or null if it is not one. */
function ownGrid(v: unknown): OwnGrid | null {
  if (typeof v !== 'object' || v === null) return null
  const { bpm, firstBeatSec, firstBarSec } = v as Record<string, unknown>
  const time = (t: unknown): number | null =>
    typeof t === 'number' && Number.isFinite(t) ? t : null
  if (typeof bpm !== 'number' || !(bpm > 0 && bpm < 1000)) return null
  return { bpm, firstBeatSec: time(firstBeatSec), firstBarSec: time(firstBarSec) }
}

/** Opens the library and answers the window's requests about it. */
function startLibrary(): void {
  const library = new Library(join(app.getPath('userData'), 'library.db'), readTags, (change) => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('library:changed', change)
  })
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((p) => typeof p === 'string') : []

  ipcMain.handle('library:contents', () => library.contents())
  ipcMain.handle('library:art', (_event, path: unknown) => library.art(String(path)))
  ipcMain.handle('library:pickFolder', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'multiSelections'] })
    if (!result.canceled) await library.add(result.filePaths)
  })
  ipcMain.handle('library:add', (_event, paths: unknown) => library.add(strings(paths)))
  ipcMain.handle('library:remove', (_event, path: unknown) => library.remove(String(path)))
  ipcMain.handle('library:scan', () => library.scan())
  ipcMain.handle(
    'library:saveAnalysis',
    (_event, path: unknown, version: unknown, analysis: Analysis) =>
      library.saveAnalysis(String(path), String(version), analysis)
  )
  // A rekordbox collection export: chosen in a dialog, or dropped on the library.
  ipcMain.handle(
    'library:importRekordbox',
    async (_event, given: unknown): Promise<ImportResult | { error: string } | null> => {
      let path = typeof given === 'string' ? given : null
      if (path === null) {
        const result = await dialog.showOpenDialog({
          title: 'Import from rekordbox',
          message: 'In rekordbox: File > Export Collection in xml format',
          filters: [{ name: 'rekordbox collection', extensions: ['xml'] }],
          properties: ['openFile']
        })
        if (result.canceled || result.filePaths.length === 0) return null
        path = result.filePaths[0]
      }
      if (extname(path).toLowerCase() !== '.xml') return { error: 'That is not an XML file' }
      try {
        const text = await readFile(path, 'utf8')
        return await library.importRekordbox(parseRekordboxXml(text, process.platform === 'win32'))
      } catch (err) {
        console.error('[library] rekordbox import failed:', err)
        return {
          error:
            err instanceof Error && err.message.startsWith('Not a rekordbox')
              ? 'That file is not a rekordbox collection export'
              : 'Could not read that file'
        }
      }
    }
  )
  ipcMain.handle('library:rekordboxCues', (_event, path: unknown) =>
    library.rekordboxCues(String(path))
  )

  // Tempo and beat grid set in Backspin, locking, and played marks.
  ipcMain.handle('library:ownGrid', (_event, path: unknown) => library.ownGrid(String(path)))
  ipcMain.handle('library:setGrid', (_event, path: unknown, grid: unknown, key: unknown) =>
    library.setGrid(
      String(path),
      ownGrid(grid),
      key === undefined ? undefined : typeof key === 'number' ? key : null
    )
  )
  ipcMain.handle('library:setLocked', (_event, paths: unknown, locked: unknown) =>
    library.setLocked(strings(paths), locked === true)
  )
  ipcMain.handle('library:setPlayed', (_event, path: unknown) =>
    library.setPlayed(String(path), Date.now())
  )
  ipcMain.handle('library:clearPlayed', () => library.clearPlayed())
  ipcMain.handle('library:setTags', (_event, paths: unknown, tags: unknown) => {
    const t = (typeof tags === 'object' && tags !== null ? tags : {}) as Record<string, unknown>
    library.setTags(strings(paths), {
      ...(t.genre === null || typeof t.genre === 'string' ? { genre: t.genre } : {}),
      ...(Array.isArray(t.addGroups) ? { addGroups: strings(t.addGroups) } : {}),
      ...(t.removeGroups === null || Array.isArray(t.removeGroups)
        ? { removeGroups: t.removeGroups === null ? null : strings(t.removeGroups) }
        : {}),
      ...(typeof t.rating === 'number' ? { rating: t.rating } : {}),
      ...(t.colour === null || typeof t.colour === 'number'
        ? { colour: t.colour as number | null }
        : {})
    })
  })

  // Tracks: out of the library, into the recycle bin, or shown where they are.
  ipcMain.handle('library:removeTracks', (_event, paths: unknown) =>
    library.removeTracks(strings(paths), true)
  )
  ipcMain.handle('library:trash', async (_event, paths: unknown) => {
    const done: string[] = []
    for (const path of strings(paths)) {
      if (!library.has(path)) continue
      try {
        await shell.trashItem(path)
        done.push(path)
      } catch (err) {
        console.error('[library] could not move to the recycle bin:', err)
      }
    }
    library.removeTracks(done, false)
    return done.length
  })
  ipcMain.handle('library:show', (_event, path: unknown) => {
    if (typeof path === 'string' && library.has(path)) shell.showItemInFolder(path)
  })

  // The user's own playlists. Imported ones cannot be changed.
  const id = (v: unknown): number => (typeof v === 'number' ? v : -1)
  ipcMain.handle('library:createPlaylist', (_event, name: unknown, paths: unknown) =>
    library.createPlaylist(String(name), strings(paths))
  )
  ipcMain.handle('library:renamePlaylist', (_event, list: unknown, name: unknown) =>
    library.renamePlaylist(id(list), String(name))
  )
  ipcMain.handle('library:deletePlaylist', (_event, list: unknown) =>
    library.deletePlaylist(id(list))
  )
  ipcMain.handle('library:addToPlaylist', (_event, list: unknown, paths: unknown) =>
    library.addToPlaylist(id(list), strings(paths))
  )
  ipcMain.handle('library:removeFromPlaylist', (_event, list: unknown, paths: unknown) =>
    library.removeFromPlaylist(id(list), strings(paths))
  )
  ipcMain.handle(
    'library:placeInPlaylist',
    (_event, list: unknown, paths: unknown, before: unknown) =>
      library.placeInPlaylist(id(list), strings(paths), typeof before === 'string' ? before : null)
  )
  ipcMain.handle('library:copyPlaylist', (_event, list: unknown) => library.copyPlaylist(id(list)))
  app.on('will-quit', () => library.close())
}

/** Saves sets in the Music folder. Returns the recording so closing the window can check on it. */
function startRecording(): Recording {
  const folder = process.env['DJ_RECORDINGS'] ?? join(app.getPath('music'), 'Backspin Recordings')
  const recording = new Recording(folder)
  let awake: number | null = null
  const letSleep = (): void => {
    if (awake !== null) powerSaveBlocker.stop(awake)
    awake = null
  }
  ipcMain.handle('recording:start', (_event, format: unknown) => {
    const chosen = RECORD_FORMATS.find((f) => f === format) ?? ('wav' satisfies RecordFormat)
    const result = recording.start(chosen)
    if (result === 'ok') awake ??= powerSaveBlocker.start('prevent-display-sleep')
    return result
  })
  ipcMain.handle('recording:append', (_event, samples: unknown, rate: unknown) => {
    if (!(samples instanceof Float32Array) || typeof rate !== 'number' || !(rate > 0)) {
      throw new Error('Not audio')
    }
    return recording.append(samples, rate)
  })
  ipcMain.handle('recording:stop', () => {
    recording.stop()
    letSleep()
    return recording.path === null ? null : basename(recording.path)
  })
  ipcMain.handle('recording:show', () => {
    if (recording.path !== null) shell.showItemInFolder(recording.path)
  })
  app.on('will-quit', () => recording.stop())
  return recording
}

function createWindow(recording: Recording): void {
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#0e0e0f',
    autoHideMenuBar: true,
    // Installed copies take theirs from the app itself; this covers Linux and `npm run dev`.
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // The sound engine's worker loads the native output module.
      nodeIntegrationInWorker: true,
      // Sound must not slow down when another window is in front.
      backgroundThrottling: false,
      sandbox: false
    }
  })

  // Sound engine reports go to the terminal the app was started from.
  mainWindow.webContents.on('console-message', (details) => {
    if (details.message.startsWith('[audio]')) console.log(details.message)
  })

  mainWindow.on('close', (event) => {
    if (!recording.active) return
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      message: 'You are still recording',
      detail:
        'Closing Backspin stops the music and ends the recording. What you have so far is saved.',
      buttons: ['Keep playing', 'Stop and close'],
      defaultId: 0,
      cancelId: 0
    })
    if (choice === 0) event.preventDefault()
    else recording.stop()
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
    // Startup budget check: DJ_STARTUP_CHECK=1 prints time-to-window and exits.
    if (process.env['DJ_STARTUP_CHECK']) {
      console.log(`startup_ms=${Math.round(process.uptime() * 1000)}`)
      app.quit()
    }
  })

  // The app is offline-only: never open or navigate to anything external in-app.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // A file dropped in the wrong place must not replace the app with that file.
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault())

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  // Matches appId in electron-builder.yml, so Windows groups the window under the shortcut's icon.
  electronApp.setAppUserModelId('com.circleforward.backspin')

  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_wc, permission, callback) =>
    callback(ALLOWED_PERMISSIONS.has(permission))
  )
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission))

  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))

  ipcMain.handle('pickAudioFiles', async (): Promise<string[]> => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Audio', extensions: [...AUDIO_EXTENSIONS] }]
    })
    return result.canceled ? [] : result.filePaths
  })

  ipcMain.handle('readFile', async (_event, path: unknown): Promise<ArrayBuffer> => {
    if (typeof path !== 'string' || !isAudioPath(path)) {
      throw new Error('Not an audio file')
    }
    const data = await readFile(path)
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
  })

  // Where the native sound output lives, or null if it has not been built for this machine.
  ipcMain.handle('nativeAddonPath', (): string | null => {
    if (process.platform !== 'win32' || process.env['DJ_FORCE_WEB_AUDIO']) return null
    const base = app.isPackaged ? process.resourcesPath : app.getAppPath()
    const path = join(base, 'native', 'dj-audio.node')
    return existsSync(path) ? path : null
  })

  // Developer self-test: DJ_SELFTEST=<audio file> loads and plays it, prints the result, quits.
  ipcMain.handle('selfTestFile', (): string | null => process.env['DJ_SELFTEST'] ?? null)
  // Developer aid: DJ_WEB_LATENCY=interactive or a number of seconds, to compare buffer sizes.
  ipcMain.handle('webLatency', (): string | null => process.env['DJ_WEB_LATENCY'] ?? null)
  ipcMain.handle('selfTestSeconds', (): string => process.env['DJ_SELFTEST_SECONDS'] ?? '0')
  ipcMain.on('selfTestDone', async (event, report: unknown) => {
    console.log('selftest=' + JSON.stringify(report))
    const shot = process.env['DJ_SELFTEST_SHOT']
    if (shot) await writeFile(shot, (await event.sender.capturePage()).toPNG())
    app.quit()
  })

  // Developer aid: DJ_NO_CONTROLLER=1 leaves the FLX4 alone, for trying a second copy of the app.
  ipcMain.handle('ignoreController', (): boolean => Boolean(process.env['DJ_NO_CONTROLLER']))

  startLibrary()
  const recording = startRecording()
  powerSaveBlocker.start('prevent-app-suspension')
  createWindow(recording)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(recording)
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
