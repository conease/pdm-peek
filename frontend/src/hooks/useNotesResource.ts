import { useEffect, useState } from 'react'
import type { ModelDetail } from '../types'
import { NotesCache, notesCaches } from '../notes'

export function useNotesResource<T>(model: ModelDetail, key: string, load: (signal: AbortSignal) => Promise<T>, enabled = true) {
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{ model: ModelDetail; key: string; data?: T; error?: string; loading: boolean }>()
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let cache = notesCaches.get(model)
    if (!cache) { cache = new NotesCache(); notesCaches.set(model, cache) }
    const cached = cache.get<T>(key)
    if (cached !== undefined) {
      setResult({ model, key, data: cached, loading: false })
      return
    }
    setResult({ model, key, loading: true })
    load(controller.signal).then(data => {
      if (controller.signal.aborted) return
      cache.set(key, data)
      setResult({ model, key, data, loading: false })
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ model, key, loading: false,
        error: error?.response?.data?.detail || '备注加载失败，请重试' })
    })
    return () => controller.abort()
  }, [model, key, load, enabled, retry])
  const current = enabled && result?.model === model && result?.key === key ? result : undefined
  return { data: current?.data, error: current?.error, loading: enabled && (current?.loading ?? true), retry: () => setRetry(n => n + 1) }
}
