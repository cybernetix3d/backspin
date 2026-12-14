import { contextBridge, ipcRenderer, webUtils } from 'electron'

const api = {
  pickAudioFiles: (): Promise<string[]> => ipcRenderer.invoke('pickAudioFiles'),
  readFile: (path: string): Promise<ArrayBuffer> => ipcRenderer.invoke('readFile', path),
  nativeAddonPath: (): Promise<string | null> => ipcRenderer.invoke('nativeAddonPath'),
  selfTestFile: (): Promise<string | null> => ipcRenderer.invoke('selfTestFile'),
  webLatency: (): Promise<string | null> => ipcRenderer.invoke('webLatency'),
  selfTestSeconds: (): Promise<string> => ipcRenderer.invoke('selfTestSeconds'),
  selfTestDone: (report: unknown): void => ipcRenderer.send('selfTestDone', report),
  /** Full path of a file dropped onto the window. */
  pathForFile: (file: File): string => webUtils.getPathForFile(file)
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
