import React, { useCallback, useState } from 'react'
import { Alert, Button, Empty, Pagination, Space, Spin, message } from 'antd'
import { ArrowLeftOutlined, CopyOutlined } from '@ant-design/icons'
import { getTableNotes, getColumnNotes, getDiagramNote } from '../api'
import { useNotesResource } from '../hooks/useNotesResource'
import { noteSource } from '../notes'
import type { ModelDetail, ObjectNotes, DiagramNoteSummary } from '../types'

export function NotesState({ loading, error, retry }: { loading: boolean; error?: string; retry: () => void }) {
  if (loading) return <div className="notes-state" role="status"><Spin size="small" /> 正在读取备注</div>
  if (error) return <Alert type="error" showIcon message={error} action={<Button size="small" onClick={retry}>重试</Button>} />
  return null
}

export function NoteTextBlock({ title, text }: { title: string; text: string }) {
  const [expanded, setExpanded] = useState(false)
  if (!text) return null
  const long = text.length > 700
  const preview = text.slice(0, 700).replace(/[\uD800-\uDBFF]$/, '')
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); message.success('备注已复制') }
    catch { message.error('复制失败，请选中文字复制') }
  }
  return <section className="note-text-block">
    <div className="note-text-heading"><strong>{title}</strong><Button size="small" type="text" icon={<CopyOutlined />} onClick={copy}>复制</Button></div>
    <div className="note-text">{long && !expanded ? preview + '…' : text}</div>
    {long && <Button size="small" type="link" onClick={() => setExpanded(value => !value)}>{expanded ? '收起' : `阅读全部（${text.length.toLocaleString()} 字符）`}</Button>}
  </section>
}

function ObjectNotesContent({ notes }: { notes: ObjectNotes }) {
  return <>
    {notes.warnings.map(w => <Alert key={w} type="warning" showIcon message={w} />)}
    <NoteTextBlock title="注释 · Comment" text={notes.comment || ''} />
    <NoteTextBlock title="描述 · Description" text={notes.description} />
    <NoteTextBlock title="附注 · Annotation" text={notes.annotation} />
    {!notes.comment && !notes.description && !notes.annotation && <Empty description="没有备注内容" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
  </>
}

function ColumnNotesReader({ model, tableId, columnId, onBack }: { model: ModelDetail; tableId: string; columnId: string; onBack: () => void }) {
  const load = useCallback((signal: AbortSignal) => getColumnNotes(model.id, tableId, columnId, model.created_at, signal), [model, tableId, columnId])
  const resource = useNotesResource(model, JSON.stringify(['column', tableId, columnId]), load)
  return <>
    <Button size="small" type="text" icon={<ArrowLeftOutlined />} onClick={onBack}>返回表备注</Button>
    <NotesState {...resource} />
    {resource.data && <><div className="column-note-title"><code>{resource.data.code}</code> · {resource.data.name}</div><ObjectNotesContent key={columnId} notes={resource.data} /></>}
  </>
}

export function TableNotesReader({ model, tableId, initialColumnId }: { model: ModelDetail; tableId: string; initialColumnId?: string }) {
  const [columnId, setColumnId] = useState(initialColumnId)
  const [page, setPage] = useState(1)
  const load = useCallback((signal: AbortSignal) => getTableNotes(model.id, tableId, model.created_at, signal), [model, tableId])
  const resource = useNotesResource(model, JSON.stringify(['table', tableId]), load, !columnId)
  if (columnId) return <ColumnNotesReader key={columnId} model={model} tableId={tableId} columnId={columnId} onBack={() => setColumnId(undefined)} />
  return <>
    <NotesState {...resource} />
    {resource.data && <>
      <ObjectNotesContent notes={resource.data.table} />
      {resource.data.columns.length > 0 && <section className="field-notes-list">
        <strong>字段备注（{resource.data.columns.length}）</strong>
        {resource.data.columns.slice((page - 1) * 10, page * 10).map(c => <div key={c.id} className="field-note-row">
          <div><code>{c.code}</code><small>{c.name}</small></div>
          <Button size="small" onClick={() => setColumnId(c.id)}>{c.has_notes ? '查看 Notes' : '查看注释'}</Button>
        </div>)}
        {resource.data.columns.length > 10 && <Pagination size="small" current={page} pageSize={10} total={resource.data.columns.length} showSizeChanger={false} onChange={setPage} />}
      </section>}
    </>}
  </>
}

export function DiagramNoteInspector({ model, note, width, onBack, onLocate }: {
  model: ModelDetail; note: DiagramNoteSummary; width: number; onBack: () => void; onLocate: (tableId: string) => void
}) {
  const load = useCallback((signal: AbortSignal) => getDiagramNote(model.id, note.id, model.created_at, signal), [model, note.id])
  const resource = useNotesResource(model, JSON.stringify(['diagram-note', note.id]), load)
  return <aside className="diagram-note-inspector" style={{ width }} aria-label="图上便签详情">
    <div className="note-inspector-header"><Button size="small" type="text" icon={<ArrowLeftOutlined />} onClick={onBack}>返回便签列表</Button><strong>{note.name}</strong><small>{noteSource(model, note)}</small></div>
    <div className="note-inspector-content">
      <NotesState {...resource} />
      {resource.data && <>
        {resource.data.warnings.map(w => <Alert key={w} type="warning" showIcon message={w} />)}
        <NoteTextBlock key={note.id} title="便签正文" text={resource.data.text} />
        {!resource.data.text && <Empty description="便签没有可读正文" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
        <section className="note-text-block"><strong>关联对象</strong><Space direction="vertical" style={{ width: '100%', marginTop: 8 }}>
          {resource.data.table_ids.map(id => <Button key={id} size="small" onClick={() => onLocate(id)}>定位到 {model.tables.find(t => t.id === id)?.code || id}</Button>)}
          {resource.data.table_ids.length === 0 && <span className="notes-muted">未指定关联对象</span>}
        </Space></section>
      </>}
    </div>
  </aside>
}
