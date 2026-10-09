import React, { useState } from 'react'
import { Empty } from 'antd'
import { useContainerSize } from '../hooks/useContainerSize'
import type { TableListItem } from '../types'

const ROW_HEIGHT = 120
const GAP = 12

export const TableListView = React.memo(function TableListView({ tables, selectedId, onSelect }: {
  tables: TableListItem[]
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  const { ref, width, height } = useContainerSize<HTMLDivElement>()
  const [scrollTop, setScrollTop] = useState(0)
  const columns = Math.max(1, Math.floor((width - 32 + GAP) / (240 + GAP)))
  const rows = Math.ceil(tables.length / columns)
  const startRow = Math.min(Math.max(0, rows - 1), Math.max(0, Math.floor((scrollTop - 16) / ROW_HEIGHT) - 2))
  const endRow = Math.min(rows, startRow + Math.ceil(height / ROW_HEIGHT) + 5)

  return (
    <div ref={ref} className="table-list-viewport" onScroll={e => setScrollTop(e.currentTarget.scrollTop)}>
      {tables.length === 0 && <Empty description="当前模块没有表" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
      <div style={{ height: rows * ROW_HEIGHT, position: 'relative' }}>
        <div style={{
          position: 'absolute', top: startRow * ROW_HEIGHT, left: 0, right: 0,
          display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: GAP,
        }}>
          {tables.slice(startRow * columns, endRow * columns).map(t => (
            <button key={t.id} className={`table-card${t.id === selectedId ? ' selected' : ''}`}
              onClick={() => onSelect(t.id)} aria-pressed={t.id === selectedId}>
              <strong title={t.code}>{t.code}</strong>
              <span title={`${t.module || '根目录表'} · ${t.name}`}>{t.name || '—'}</span>
              <small title={t.comment || undefined}>{t.column_count} 字段{t.notes_count ? ` · Notes ${t.notes_count}` : ''}{t.comment ? ` · ${t.comment}` : ''}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
})
