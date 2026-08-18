import React, { useState } from 'react'
import { Tree, Input, Badge, Empty, Spin } from 'antd'
import { TableOutlined, KeyOutlined, ColumnHeightOutlined } from '@ant-design/icons'
import type { TreeDataNode } from 'antd'
import type { TableListItem } from '../types'

interface ModelTreeProps {
  tables: TableListItem[]
  selectedId: string | null
  onSelect: (tableId: string) => void
  loading?: boolean
  width?: number
}

export const ModelTree: React.FC<ModelTreeProps> = ({ tables, selectedId, onSelect, loading, width = 260 }) => {
  const [search, setSearch] = useState('')

  const filtered = tables.filter(t => {
    if (!search) return true
    const q = search.toLowerCase()
    return t.code.toLowerCase().includes(q) || t.name.toLowerCase().includes(q) || (t.comment || '').toLowerCase().includes(q)
  })

  const treeData: TreeDataNode[] = filtered.map(t => ({
    key: t.id,
    title: (
      <div
        onClick={(e) => {
          e.stopPropagation()
          onSelect(t.id)
        }}
        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0', cursor: 'pointer' }}
      >
        <TableOutlined style={{ color: 'var(--color-accent)', fontSize: 14 }} />
        <span style={{ fontWeight: t.id === selectedId ? 600 : 400 }}>
          {t.code}
        </span>
        <span style={{ color: 'var(--color-text-muted)', fontSize: 11 }}>
          {t.name}
        </span>
        <Badge
          count={t.column_count}
          style={{
            backgroundColor: '#eef0f4',
            color: 'var(--color-text-muted)',
            fontSize: 10,
            minWidth: 18,
            height: 16,
            lineHeight: '16px',
            borderRadius: 8,
          }}
        />
      </div>
    ),
  }))

  return (
    <div style={{
      width: width,
      background: '#fff',
      borderRight: '1px solid #e0e3e8',
      display: 'flex',
      flexDirection: 'column',
      flexShrink: 0,
    }}>
      <div style={{ padding: '12px 12px 8px', borderBottom: '1px solid #f0f1f3' }}>
        <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8, color: 'var(--color-text)' }}>
          数据模型
          <span style={{ fontWeight: 400, color: 'var(--color-text-muted)', marginLeft: 4 }}>
            ({tables.length} 表)
          </span>
        </div>
        <Input.Search
          size="small"
          placeholder="搜索表名..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          allowClear
        />
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: '4px 8px' }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 24 }}>
            <Spin size="small" />
          </div>
        ) : treeData.length === 0 ? (
          <Empty description="无匹配表" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <Tree
            treeData={treeData}
            selectedKeys={selectedId ? [selectedId] : []}
            onSelect={(keys) => {
              if (keys[0]) onSelect(keys[0] as string)
            }}
            blockNode
            showLine={{ showLeafIcon: false }}
          />
        )}
      </div>

      <div style={{
        padding: '8px 12px',
        borderTop: '1px solid #f0f1f3',
        fontSize: 11,
        color: 'var(--color-text-muted)',
        display: 'flex',
        gap: 12,
      }}>
        <span><KeyOutlined style={{ color: '#ef4444' }} /> 主键</span>
        <span><ColumnHeightOutlined style={{ color: 'var(--color-accent)' }} /> 外键</span>
      </div>
    </div>
  )
}
