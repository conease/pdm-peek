import { useMemo, useState } from 'react'
import { App } from 'antd'
import { exportErrorMessage } from '../api'
import { newEditId, type EditPreview, type PdmEdit, type SaveTable } from '../pdmEditing'
import type { TableDetail } from '../types'

type Continue = () => void
interface Submission {
  change: PdmEdit
  id: string
  next?: Continue
}

export function useTableEditing(table: TableDetail | null, busy: boolean,
  apply: (change: PdmEdit, id: string, confirmation?: string) => Promise<EditPreview | null>) {
  const { modal } = App.useApp()
  const baseline = useMemo<SaveTable | null>(() => table && ({
    kind: 'save_table', table_id: table.id, module_id: table.module_id ?? null, diagram_id: null,
    name: table.name, code: table.code, comment: table.comment ?? '',
    columns: table.columns.map(col => ({
      id: col.id, name: col.name, code: col.code, comment: col.comment ?? '',
      data_type: col.data_type, length: col.length, precision: col.precision, scale: col.scale,
      mandatory: col.declared_mandatory,
    })),
    primary_key: table.primary_key_column_ids,
  }), [table])
  const [modified, setModified] = useState<SaveTable | null>(null)
  const [leave, setLeave] = useState<Continue | null>(null)
  const [pending, setPending] = useState<(Submission & EditPreview) | null>(null)
  const value = modified ?? baseline
  const dirty = !!modified && JSON.stringify(modified) !== JSON.stringify(baseline)
  const undo = () => setModified(null)
  const guard = (next: Continue) => {
    if (busy || pending) return
    if (dirty) setLeave(() => next)
    else {
      undo()
      next()
    }
  }

  async function submit(request: Submission, confirmation?: string) {
    try {
      const preview = await apply(request.change, request.id, confirmation)
      if (preview) {
        setPending({ ...request, ...preview })
        return
      }
      setPending(null)
      undo()
      request.next?.()
    } catch (error) {
      setPending(null)
      modal.error({ title: '应用失败', content: await exportErrorMessage(error) })
    }
  }
  return {
    value, dirty, setValue: setModified, undo, guard,
    submit: (change: PdmEdit) => submit({ change, id: newEditId() }),
    leave, stay: () => setLeave(null),
    discard: () => { undo(); setLeave(null); leave?.() },
    applyAndLeave: () => {
      setLeave(null)
      if (value && leave) void submit({ change: value, id: newEditId(), next: leave })
    },
    pending, cancelPreview: () => setPending(null),
    confirm: () => pending && submit(pending, pending.confirmation),
  }
}
