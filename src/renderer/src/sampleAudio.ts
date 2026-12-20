// PCM can be several megabytes per pad. Keep it out of the synchronous settings store.
import type { SampleClip } from './sampler'

const STORE = 'clips'

async function request<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('backspin-sampler', 1)
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { autoIncrement: true })
    open.onerror = () => reject(open.error)
    open.onsuccess = () => resolve(open.result)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const op = run(tx.objectStore(STORE))
      // Even after a successful request, the transaction can still fail (e.g. disk full).
      tx.onabort = () => reject(tx.error)
      tx.oncomplete = () => resolve(op.result)
    })
  } finally {
    db.close()
  }
}

/** A new key on every save keeps pending edits independent of the current pad. */
export async function storeAudio(clip: SampleClip): Promise<number> {
  return Number(await request('readwrite', (store) => store.add(clip)))
}

export function readAudio(id: number): Promise<SampleClip | undefined> {
  return request('readonly', (store) => store.get(id))
}

export function deleteAudio(id: number): Promise<void> {
  return request('readwrite', (store) => store.delete(id))
}
