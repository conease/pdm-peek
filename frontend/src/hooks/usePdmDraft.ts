import { useEffect, useRef, useState } from 'react'
import { editPdm, fetchSamplePdm, getModel, restorePdm, uploadPdm } from '../api'
import { type PdmDraft, DraftConflict, readDraft, writeDraft } from '../pdmDraft'
import { newEditId, type PdmEdit } from '../pdmEditing'

type SaveStatus = 'saved' | 'unsaved' | 'conflict'

export function usePdmDraft() {
  const [saved, setSaved] = useState<PdmDraft | null>(null)
  const [active, setActive] = useState<PdmDraft | null>(null)
  const [status, setStatus] = useState<SaveStatus>('saved')
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const savedRevision = useRef<string | null>(null)

  useEffect(() => {
    let live = true
    readDraft().then(draft => {
      if (!live) return
      setSaved(draft)
      savedRevision.current = draft?.revision ?? null
    }).catch(() => {
      if (live) setStatus('unsaved')
    }).finally(() => {
      if (live) setReady(true)
    })
    return () => { live = false }
  }, [])

  async function run<T>(action: () => Promise<T>): Promise<T> {
    if (locked.current) throw new Error('请等待当前操作完成')
    locked.current = true
    setBusy(true)
    try {
      return await action()
    } catch (error) {
      if (error instanceof DraftConflict) setStatus('conflict')
      throw error
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  async function persist(draft: PdmDraft, replacing: boolean) {
    try {
      await writeDraft(savedRevision.current, draft)
    } catch (error) {
      if (error instanceof DraftConflict) throw error
      if (replacing && (active !== null || savedRevision.current !== null)) {
        throw new Error('浏览器无法保存新文件，当前草稿仍保留。')
      }
      setStatus('unsaved')
      return
    }
    savedRevision.current = draft.revision
    setStatus('saved')
    setSaved(draft)
  }

  const replace = (file?: File) => run(async () => {
    const input = file ?? await fetchSamplePdm()
    if (input.size > 50 * 1024 * 1024) throw new Error('文件过大：最大支持 50 MiB')
    const res = await uploadPdm(input)
    const detail = await getModel(res.model_id)
    const draft = {
      revision: newEditId(), filename: input.name, savedAt: Date.now(), original: input, current: input,
    }
    await persist(draft, true)
    setActive(draft)
    return detail
  })

  const resume = () => run(async () => {
    const latest = await readDraft()
    setSaved(latest)
    if (!latest) {
      savedRevision.current = null
      setActive(null)
      setStatus('saved')
      return null
    }
    const detail = await restorePdm(latest.current, latest.filename)
    savedRevision.current = latest.revision
    setActive(latest)
    setStatus('saved')
    return detail
  })

  const apply = (change: PdmEdit, editId: string, confirmation?: string) => run(async () => {
    if (!active) throw new Error('请先打开 PDM 文件')
    if (status === 'conflict') throw new DraftConflict()
    const latest = await readDraft().catch(() => undefined)
    if (latest !== undefined && (latest?.revision ?? null) !== savedRevision.current) throw new DraftConflict()
    const result = await editPdm(active.current, active.filename, change, editId, confirmation)
    if ('impacts' in result) return result
    const detail = await getModel(result.modelId)
    const draft = { ...active, current: result.file, savedAt: Date.now(), revision: newEditId() }
    await persist(draft, false)
    setActive(draft)
    return { detail }
  })

  return { active, saved, status, ready, busy, replace, resume, apply }
}
