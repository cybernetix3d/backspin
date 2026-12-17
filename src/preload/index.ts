import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { RecordFormat, StartResult } from '../main/recording'
import type {
  Analysis,
  ImportResult,
  LibraryChange,
  LibraryContents,
  OwnGrid,
  RekordboxCues,
  TrackTags
} from '../shared/library'

const api = {
  pickAudioFiles: (): Promise<string[]> => ipcRenderer.invoke('pickAudioFiles'),
  readFile: (path: string): Promise<ArrayBuffer> => ipcRenderer.invoke('readFile', path),
  nativeAddonPath: (): Promise<string | null> => ipcRenderer.invoke('nativeAddonPath'),
  selfTestFile: (): Promise<string | null> => ipcRenderer.invoke('selfTestFile'),
  webLatency: (): Promise<string | null> => ipcRenderer.invoke('webLatency'),
  selfTestSeconds: (): Promise<string> => ipcRenderer.invoke('selfTestSeconds'),
  selfTestDone: (report: unknown): void => ipcRenderer.send('selfTestDone', report),
  ignoreController: (): Promise<boolean> => ipcRenderer.invoke('ignoreController'),
  library: {
    contents: (): Promise<LibraryContents> => ipcRenderer.invoke('library:contents'),
    art: (path: string): Promise<Uint8Array | null> => ipcRenderer.invoke('library:art', path),
    pickFolder: (): Promise<void> => ipcRenderer.invoke('library:pickFolder'),
    add: (paths: string[]): Promise<void> => ipcRenderer.invoke('library:add', paths),
    remove: (path: string): Promise<void> => ipcRenderer.invoke('library:remove', path),
    scan: (): Promise<void> => ipcRenderer.invoke('library:scan'),
    saveAnalysis: (path: string, version: string, analysis: Analysis): Promise<boolean> =>
      ipcRenderer.invoke('library:saveAnalysis', path, version, analysis),
    /** Without a path, asks for the file. Null when the dialog was cancelled. */
    importRekordbox: (path?: string): Promise<ImportResult | { error: string } | null> =>
      ipcRenderer.invoke('library:importRekordbox', path),
    rekordboxCues: (path: string): Promise<RekordboxCues | null> =>
      ipcRenderer.invoke('library:rekordboxCues', path),
    ownGrid: (path: string): Promise<OwnGrid | null> => ipcRenderer.invoke('library:ownGrid', path),
    /** Null forgets it. The key is left as it is unless given. False for locked tracks. */
    setGrid: (path: string, grid: OwnGrid | null, key?: number | null): Promise<boolean> =>
      ipcRenderer.invoke('library:setGrid', path, grid, key),
    setLocked: (paths: string[], locked: boolean): Promise<void> =>
      ipcRenderer.invoke('library:setLocked', paths, locked),
    setPlayed: (path: string): Promise<void> => ipcRenderer.invoke('library:setPlayed', path),
    /** Stars and a colour tag; what is left out stays as it is. */
    setTags: (paths: string[], tags: TrackTags): Promise<void> =>
      ipcRenderer.invoke('library:setTags', paths, tags),
    clearPlayed: (): Promise<void> => ipcRenderer.invoke('library:clearPlayed'),
    /** Out of the library. The files stay where they are. */
    removeTracks: (paths: string[]): Promise<void> =>
      ipcRenderer.invoke('library:removeTracks', paths),
    /** Moves the files to the recycle bin. Returns how many went. */
    trash: (paths: string[]): Promise<number> => ipcRenderer.invoke('library:trash', paths),
    /** Shows the file in Explorer or Finder. */
    show: (path: string): Promise<void> => ipcRenderer.invoke('library:show', path),
    createPlaylist: (name: string, paths: string[] = []): Promise<number> =>
      ipcRenderer.invoke('library:createPlaylist', name, paths),
    renamePlaylist: (id: number, name: string): Promise<boolean> =>
      ipcRenderer.invoke('library:renamePlaylist', id, name),
    deletePlaylist: (id: number): Promise<boolean> =>
      ipcRenderer.invoke('library:deletePlaylist', id),
    addToPlaylist: (id: number, paths: string[]): Promise<number> =>
      ipcRenderer.invoke('library:addToPlaylist', id, paths),
    removeFromPlaylist: (id: number, paths: string[]): Promise<number> =>
      ipcRenderer.invoke('library:removeFromPlaylist', id, paths),
    /** Moves or adds tracks to just before `before`, or to the end for null. */
    placeInPlaylist: (id: number, paths: string[], before: string | null): Promise<boolean> =>
      ipcRenderer.invoke('library:placeInPlaylist', id, paths, before),
    copyPlaylist: (id: number): Promise<number | null> =>
      ipcRenderer.invoke('library:copyPlaylist', id),
    onChange: (cb: (change: LibraryChange) => void): void => {
      ipcRenderer.on('library:changed', (_event, change: LibraryChange) => cb(change))
    }
  },
  recording: {
    start: (format: RecordFormat): Promise<StartResult> =>
      ipcRenderer.invoke('recording:start', format),
    /** Returns the length on disk so far, in seconds. */
    append: (samples: Float32Array, sampleRate: number): Promise<number> =>
      ipcRenderer.invoke('recording:append', samples, sampleRate),
    /** Returns the file's name. */
    stop: (): Promise<string | null> => ipcRenderer.invoke('recording:stop'),
    /** Shows the last recording in Finder or Explorer. */
    show: (): Promise<void> => ipcRenderer.invoke('recording:show')
  },
  /** Full path of a file dropped onto the window. */
  pathForFile: (file: File): string => webUtils.getPathForFile(file)
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
