import { triggerDownload } from './api'

export interface PdmDraft {
  revision: string
  filename: string
  savedAt: number
  original: Blob
  current: Blob
}

export class DraftConflict extends Error {
  constructor() {
    super('另一标签页已更新草稿，请重新载入最近草稿后再编辑。')
  }
}

const STORE = 'drafts'
const KEY = 'latest'

function openDraftDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('pdm-peek', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function readDraft(): Promise<PdmDraft | null> {
  const db = await openDraftDb()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY)
      request.onsuccess = () => resolve(request.result || null)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

export async function writeDraft(expected: string | null, draft: PdmDraft): Promise<void> {
  const db = await openDraftDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const request = store.get(KEY)
      let failure: unknown
      request.onsuccess = () => {
        if ((request.result?.revision ?? null) !== expected) {
          failure = new DraftConflict()
          tx.abort()
          return
        }
        try {
          store.put(draft, KEY)
        } catch (error) {
          failure = error
          tx.abort()
        }
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(failure || tx.error || new Error('浏览器无法保存草稿'))
    })
  } finally {
    db.close()
  }
}

export function downloadDraft(draft: PdmDraft) {
  triggerDownload(draft.current, draft.filename.replace(/\.pdm$/i, '') + '-edited.pdm')
}
