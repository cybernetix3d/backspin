import { contextBridge, ipcRenderer, webUtils } from 'electron'

const api = {
  pickAudioFiles: (): Promise<string[]> => ipcRenderer.invoke('pickAudioFiles'),
  readFile: (path: string): Promise<ArrayBuffer> => ipcRenderer.invoke('readFile', path),
  /** Full path of a file dropped onto the window. */
  pathForFile: (file: File): string => webUtils.getPathForFile(file)
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
