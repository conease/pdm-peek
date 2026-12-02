import { useEffect, useState } from 'react'
import { Alert, Button, Input, Modal, Select, Spin } from 'antd'
import { TableFields } from './TableFields'
import { exportErrorMessage, getEditableTable } from '../api'
import { type EditableTable, type PdmEdit, type SaveReference, type SaveTable } from '../pdmEditing'
import type { ModelDetail, TableListItem } from '../types'

export type EditorTarget = { mode: 'table' | 'references'; table?: TableListItem }

interface Props {
  model: ModelDetail
  moduleId: string | null
  target: EditorTarget
  onClose: () => void
  value: SaveTable | null
  dirty: boolean
  disabled: boolean
  onChange: (value: SaveTable) => void
  onUndo: () => void
  onApply: (change: PdmEdit) => void
}

const rootLabel = '根目录'

function useEditableTable(modelId: string, tableId: string | undefined) {
  const [loaded, setLoaded] = useState<{ id: string; data?: EditableTable; error?: string }>()
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!tableId) return
    const controller = new AbortController()
    getEditableTable(modelId, tableId, controller.signal).then(data => {
      if (!controller.signal.aborted) setLoaded({ id: tableId, data })
    }).catch(async error => {
      const reason = await exportErrorMessage(error)
      if (!controller.signal.aborted) setLoaded({ id: tableId, error: reason })
    })
    return () => controller.abort()
  }, [modelId, tableId, retry])
  return {
    data: loaded?.id === tableId ? loaded?.data : undefined,
    error: loaded?.id === tableId ? loaded?.error : undefined,
    reload: () => { setLoaded(undefined); setRetry(retry + 1) },
  }
}

export function PdmEditor({ model, moduleId, target, value, dirty, disabled, onChange, onUndo, onClose, onApply }: Props) {
  const { data, error, reload } = useEditableTable(model.id, target.mode === 'references' ? target.table?.id : undefined)
  const title = target.mode === 'references' ? `编辑外键 · ${target.table?.code}` : target.table ? `维护 · ${target.table.code}` : '新建表'
  return <Modal title={title} width={target.mode === 'table' ? 1000 : 650} open footer={null}
    onCancel={onClose} closable={!disabled} maskClosable={false} keyboard={!disabled}>
    {target.mode === 'table' && <TableForm model={model} moduleId={moduleId} existing={target.table ? value : null}
      dirty={dirty} disabled={disabled} onChange={onChange} onUndo={onUndo} onApply={onApply} />}
    {target.mode === 'references' && (error
      ? <Alert showIcon type="error" message={error} action={<Button onClick={reload}>重试</Button>} />
      : target.table && data
        ? <ReferenceForm model={model} table={target.table} data={data} disabled={disabled} onApply={onApply} />
        : <Spin />)}
  </Modal>
}

function diagramChoices(model: ModelDetail, moduleId?: string | null) {
  return (model.diagrams ?? []).filter(d => d.physical && (moduleId === undefined || (d.module_id || null) === moduleId))
}

function TableForm({ model, moduleId, existing, dirty, disabled, onChange, onUndo, onApply }: {
  model: ModelDetail; moduleId: string | null; existing: SaveTable | null; dirty: boolean
  disabled: boolean; onChange: (draft: SaveTable) => void; onUndo: () => void; onApply: (change: PdmEdit) => void
}) {
  const [created, setCreated] = useState<SaveTable>(() => {
    const diagrams = diagramChoices(model, moduleId || null)
    return {
      kind: 'save_table', table_id: null, module_id: moduleId || null,
      diagram_id: diagrams.length === 1 ? diagrams[0].id : null,
      name: '', code: '', comment: '', columns: [], primary_key: [],
    }
  })
  const draft = existing ?? created
  const setDraft = existing ? onChange : setCreated
  const update = (patch: Partial<SaveTable>) => setDraft({ ...draft, ...patch })
  const diagrams = diagramChoices(model, draft.module_id)
  return <div className="pdm-editor-form">
    {!existing && <div className="pdm-editor-grid">
      <label>所属模块
        <Select aria-label="所属模块" showSearch optionFilterProp="label" disabled={disabled} value={draft.module_id ?? ''}
          options={[{ label: rootLabel, value: '' }, ...(model.modules ?? []).map(m => ({
            label: `${m.path} · ${m.code ? m.code + ' · ' : ''}${m.id}`, value: m.id,
          }))]} onChange={id => {
            const choices = diagramChoices(model, id || null)
            update({ module_id: id || null, diagram_id: choices.length === 1 ? choices[0].id : null })
          }} />
      </label>
      <label>物理图
        <Select aria-label="新表物理图" disabled={disabled || !diagrams.length} value={draft.diagram_id ?? undefined}
          placeholder={diagrams.length ? '请选择物理图' : '此模块没有物理图'} options={diagrams.map(d => ({ label: `${d.name} · ${d.id}`, value: d.id }))}
          onChange={diagram_id => update({ diagram_id })} />
      </label>
    </div>}
    <div className="pdm-editor-grid">
      <label>表名称<Input value={draft.name} disabled={disabled} onChange={e => update({ name: e.target.value })} /></label>
      <label>表代码<Input value={draft.code} disabled={disabled} onChange={e => update({ code: e.target.value })} /></label>
    </div>
    <label>表注释<Input.TextArea rows={2} value={draft.comment} disabled={disabled}
      onChange={e => update({ comment: e.target.value })} /></label>

    <TableFields showParameters draft={draft} onChange={setDraft} disabled={disabled} dirty={existing ? dirty : true}
      onUndo={existing ? onUndo : undefined} onApply={() => onApply(draft)} />
    {existing?.table_id && <div className="pdm-editor-actions">
      <Button danger disabled={disabled} onClick={() => onApply({ kind: 'delete', object_type: 'Table', id: existing.table_id! })}>删除表</Button>
    </div>}
  </div>
}

function ReferenceForm({ model, table, data, disabled, onApply }: {
  model: ModelDetail; table: TableListItem; data: EditableTable; disabled: boolean; onApply: (change: PdmEdit) => void
}) {
  const diagrams = diagramChoices(model)
  const empty: SaveReference = {
    kind: 'save_reference', reference_id: null, parent_table_id: '', child_table_id: table.id,
    parent_key_id: '', child_columns: [], name: '', code: '', diagram_id: diagrams.length === 1 ? diagrams[0].id : null,
  }
  const [draft, setDraft] = useState(empty)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const parent = useEditableTable(model.id, draft.parent_table_id === table.id ? undefined : draft.parent_table_id)
  const parentData = draft.parent_table_id === table.id ? data : parent.data
  const key = parentData?.keys.find(item => item.id === draft.parent_key_id) || (!draft.parent_key_id
    ? parentData?.keys.find(item => item.column_ids.length > 0 && item.column_ids.join(',') === Object.keys(mapping).join(','))
    : undefined)
  const update = (patch: Partial<SaveReference>) => setDraft(prev => ({ ...prev, ...patch }))
  const moduleNames = new Map((model.modules ?? []).map(m => [m.id, m.path]))
  const selectReference = (id: string) => {
    const ref = data.references.find(item => item.id === id)
    setMapping(ref ? Object.fromEntries(ref.joins.map(join => [join.column2_id, join.column1_id])) : {})
    setDraft(ref ? {
      ...empty, reference_id: ref.id, parent_table_id: ref.parent_table_id,
      parent_key_id: ref.parent_key_id ?? '', name: ref.name, code: ref.code, diagram_id: null,
    } : empty)
  }
  return <div className="pdm-editor-form">
    <label>子表<Input value={table.code} readOnly /></label>
    <label>外键
      <Select aria-label="外键" value={draft.reference_id || ''} disabled={disabled} onChange={selectReference}
        options={[{ value: '', label: '新建外键' }, ...data.references.map(ref => ({ value: ref.id, label: ref.code || ref.name || ref.id }))]} />
    </label>
    <div className="pdm-editor-grid">
      <label>名称<Input value={draft.name} disabled={disabled} onChange={e => update({ name: e.target.value })} /></label>
      <label>代码<Input value={draft.code} disabled={disabled} onChange={e => update({ code: e.target.value })} /></label>
    </div>
    <div className="pdm-editor-grid">
      <label>父表
        <Select aria-label="父表" showSearch optionFilterProp="label" placeholder="请选择父表" disabled={disabled}
          value={draft.parent_table_id || undefined} options={model.tables.map(item => ({
            value: item.id, label: `${item.code || item.name} · ${item.module_id ? moduleNames.get(item.module_id) : rootLabel} · ${item.id}`,
          }))} onChange={parent_table_id => {
            setMapping({})
            update({ parent_table_id, parent_key_id: '' })
          }} />
      </label>
      <label>父键
        <Select aria-label="父键" placeholder="请选择父键" disabled={disabled || !parentData?.keys.length}
          value={key?.id ?? undefined} options={parentData?.keys.map(item => ({
            value: item.id, label: `${item.code || item.name} · ${item.column_ids.map(id => parentData.columns.find(col => col.id === id)?.code || id).join('、')}`,
          }))} onChange={parent_key_id => update({ parent_key_id })} />
      </label>
    </div>
    {draft.parent_table_id && !parentData && !parent.error && <Spin size="small" />}
    {parent.error && <Alert showIcon type="error" message={parent.error} action={<Button onClick={parent.reload}>重试</Button>} />}
    {parentData && !parentData.keys.length && <Alert showIcon type="info" message="所选父表没有可引用的键" />}
    {key && <fieldset className="pdm-column-edit">
      <legend>按父键顺序映射字段</legend>
      {key.column_ids.map((id, index) => {
        const col = parentData?.columns.find(col => col.id === id)
        return <label key={id}>{index + 1}. {col?.code || id}{col?.data_type ? ` · ${col.data_type}` : ''}
          <Select aria-label={`父列 ${col?.code || id} 的对应子列`} placeholder="请选择对应子列" disabled={disabled}
            value={mapping[id] || undefined} onChange={child => setMapping(prev => ({ ...prev, [id]: child }))}
            options={data.columns.map(col => ({ value: col.id, label: `${col.code} · ${col.data_type}` }))} />
        </label>
      })}
    </fieldset>}
    {!!diagrams.length && <label>物理图（两端表均在图上时绘制关系线）
      <Select aria-label="关系物理图" allowClear disabled={disabled} value={draft.diagram_id ?? undefined}
        placeholder="选择物理图" options={diagrams.map(d => ({
          label: `${d.name} · ${d.module_id ? moduleNames.get(d.module_id) : rootLabel} · ${d.id}`, value: d.id,
        }))} onChange={diagram_id => update({ diagram_id: diagram_id ?? null })} />
    </label>}
    <div className="pdm-editor-actions">
      {draft.reference_id && <Button danger disabled={disabled} onClick={() => onApply({
        kind: 'delete', object_type: 'Reference', id: draft.reference_id!,
      })}>解除外键</Button>}
      <Button type="primary" disabled={disabled} onClick={() => onApply({
        ...draft, parent_key_id: key?.id || '', child_columns: key?.column_ids.map(id => mapping[id] || '') || [],
      })}>应用</Button>
    </div>
  </div>
}
