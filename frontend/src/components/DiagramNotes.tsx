import React, { useCallback, useState } from 'react'
import { Button, Empty, Modal, Pagination, Select } from 'antd'
import { FileTextOutlined } from '@ant-design/icons'
import { getDiagramNotes } from '../api'
import { useNotesResource } from '../hooks/useNotesResource'
import { noteDiagramOptions, noteSource } from '../notes'
import { NotesState } from './NotesReader'
import type { ModelDetail, DiagramNoteSummary } from '../types'

interface Props {
  model: ModelDetail
  moduleId: string | null
  diagramId: string | null
  onDiagramChange: (id: string | null) => void
  onSelect: (note: DiagramNoteSummary) => void
}

function DiagramNotesList({ model, moduleId, diagramId, onDiagramChange, onSelect, compact = false }: Props & { compact?: boolean }) {
  const [page, setPage] = useState(1)
  const pageSize = compact ? 4 : 12
  const load = useCallback((signal: AbortSignal) => getDiagramNotes(model.id, model.created_at, moduleId, diagramId, (page - 1) * pageSize, pageSize, signal), [model, moduleId, diagramId, page, pageSize])
  const resource = useNotesResource(model, JSON.stringify(['diagram-notes', moduleId, diagramId, page, pageSize]), load)
  const selectDiagram = (value: string) => {
    setPage(1)
    onDiagramChange(value === '*' ? null : value === '' ? '' : value.slice('diagram:'.length))
  }
  return <section className={`diagram-notes-list${compact ? ' compact' : ''}`} aria-label="图上便签列表">
    <div className="diagram-notes-heading"><strong><FileTextOutlined /> 图上便签{resource.data ? `（${resource.data.total}）` : ''}</strong>
      <Select size="small" aria-label="便签来源图" value={diagramId === null ? '*' : diagramId === '' ? '' : `diagram:${diagramId}`} options={noteDiagramOptions(model, moduleId)} onChange={selectDiagram} popupMatchSelectWidth={false} />
    </div>
    <NotesState {...resource} />
    {resource.data && <>
      {resource.data.items.length === 0 && <Empty description="此范围没有图上便签" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
      <div className="diagram-notes-cards">
        {resource.data.items.map(note => <button type="button" key={note.id} className="diagram-note-card" onClick={() => onSelect(note)}>
          <strong>{note.name}</strong><small title={noteSource(model, note)}>{noteSource(model, note)}</small>
          <p>{note.preview || '暂无可读摘要，点击查看全文'}</p><span>{note.table_ids.length ? `${note.table_ids.length} 个关联对象` : '未指定关联对象'} · 查看全文</span>
        </button>)}
      </div>
      {resource.data.total > pageSize && <Pagination size="small" current={page} pageSize={pageSize} total={resource.data.total} showSizeChanger={false} onChange={setPage} />}
    </>}
  </section>
}

export function DiagramNotesShelf(props: Props) {
  return <DiagramNotesList key={JSON.stringify([props.moduleId, props.diagramId])} {...props} compact />
}

export function DiagramNotesDialog({ open, onClose, ...props }: Props & { open: boolean; onClose: () => void }) {
  return <Modal title="图上便签" open={open} onCancel={onClose} footer={<Button onClick={onClose}>关闭</Button>} width={760} destroyOnClose>
    {open && <DiagramNotesList key={JSON.stringify([props.moduleId, props.diagramId])} {...props} onSelect={note => { props.onSelect(note); onClose() }} />}
  </Modal>
}
