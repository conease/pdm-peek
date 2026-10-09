import React, { useEffect, useMemo, useState, useRef } from 'react'
import { Tree, Input, Badge, Empty, Spin, Tag, Tooltip } from 'antd'
import {
  TableOutlined,
  KeyOutlined,
  ColumnHeightOutlined,
  SearchOutlined,
  DatabaseOutlined,
  FileTextOutlined,
} from '@ant-design/icons'
import type { TreeDataNode } from 'antd'
import type { TableListItem, SearchTableResult, ModelModule } from '../types'
import { searchTables } from '../api'
import { ModuleBrowser } from './ModuleBrowser'
import { EMPTY_MODULES } from '../modules'
import { useContainerSize } from '../hooks/useContainerSize'

interface ModelTreeProps {
  tables: TableListItem[]
  selectedId: string | null
  onSelect: (tableId: string) => void
  loading?: boolean
  width?: number
  modelId: string | null
  modules?: ModelModule[]
  moduleId?: string | null
  onModuleSelect?: (id: string | null) => void
  totalTables?: number
  rootTableCount?: number
}

type Mode = 'browse' | 'search'
type ModelTreeNode = TreeDataNode & { table: TableListItem; match?: SearchTableResult }

export const ModelTree = React.memo(function ModelTree({
  tables,
  selectedId,
  onSelect,
  loading,
  width = 260,
  modelId, modules = EMPTY_MODULES, moduleId = null, onModuleSelect,
  totalTables = tables.length, rootTableCount = tables.length,
}: ModelTreeProps) {
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<Mode>('browse')
  const [searchResults, setSearchResults] = useState<SearchTableResult[]>([])
  const [searching, setSearching] = useState(false)
  const { ref: listRef, height: listHeight } = useContainerSize<HTMLDivElement>()
  const [searchError, setSearchError] = useState('')
  const reqStampRef = useRef(0)

  // Cancel obsolete queries; clearing the input also invalidates any pending response.
  useEffect(() => {
    const stamp = ++reqStampRef.current
    const controller = new AbortController()
    const q = query.trim()
    setSearchError('')
    if (!modelId || !q) {
      setMode('browse')
      setSearchResults([])
      setSearching(false)
      return () => controller.abort()
    }
    setMode('search')
    setSearching(true)
    const timer = window.setTimeout(async () => {
      try {
        const results = await searchTables(modelId, q, controller.signal, moduleId)
        if (stamp === reqStampRef.current && !controller.signal.aborted) setSearchResults(results)
      } catch {
        if (!controller.signal.aborted && stamp === reqStampRef.current) {
          setSearchResults([])
          setSearchError('搜索失败，请修改关键词重试')
        }
      } finally {
        if (!controller.signal.aborted && stamp === reqStampRef.current) setSearching(false)
      }
    }, 220)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [modelId, query, moduleId])

  const browseRows = useMemo(() => {
    if (mode === 'search') return []
    const q = query.trim().toLowerCase()
    if (!q) return tables
    // 浏览模式下也做一层本地表名/中文/注释的即时过滤（不做列级）
    return tables.filter(t =>
      t.code.toLowerCase().includes(q)
      || t.name.toLowerCase().includes(q)
      || (t.comment || '').toLowerCase().includes(q),
    )
  }, [tables, query, mode])

  const renderBrowseRow = (t: TableListItem): TreeDataNode => ({
    key: t.id,
    title: (
      <TreeRowWrapper onClick={() => onSelect(t.id)}>
        <TableOutlined style={{ color: 'var(--color-accent)', fontSize: 14 }} />
        <span style={{ fontWeight: t.id === selectedId ? 600 : 400 }}>{t.code}</span>
        <span style={{ color: 'var(--color-text-muted)', fontSize: 11 }}>{t.name}</span>
        {!!t.notes_count && <Tooltip title={`${t.notes_count} 条 Notes，选择后查看右侧备注页`}><FileTextOutlined style={{ color: 'var(--color-brand)' }} /></Tooltip>}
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
      </TreeRowWrapper>
    ),
  })

  const renderSearchRow = (r: SearchTableResult): TreeDataNode => ({
    key: r.id,
    title: (
      <TreeRowWrapper onClick={() => onSelect(r.id)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <TableOutlined style={{ color: 'var(--color-brand)', fontSize: 14 }} />
            <span style={{ fontWeight: r.id === selectedId ? 600 : 500 }}>{r.code}</span>
            <span style={{ color: 'var(--color-text-muted)', fontSize: 11 }}>{r.name}</span>
            <HitTypes tags={r.hit_types} />
          </div>
          {r.hit_columns.length > 0 && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 4,
                paddingLeft: 20,
                marginTop: 2,
              }}
            >
              {r.hit_columns.slice(0, 4).map(c => (
                <Tooltip
                  key={c.code}
                  title={
                    <div style={{ fontSize: 12, lineHeight: 1.6 }}>
                      <div><b>{c.code}</b> · {c.name || '—'}</div>
                      {c.data_type && <div style={{ opacity: 0.8 }}>类型: {c.data_type}</div>}
                      {c.comment && <div style={{ opacity: 0.8 }}>注释: {c.comment}</div>}
                    </div>
                  }
                >
                  <Tag
                    color="purple"
                    style={{
                      marginInlineEnd: 0,
                      fontSize: 10.5,
                      padding: '0 6px',
                      lineHeight: '18px',
                      height: 18,
                      userSelect: 'none',
                    }}
                  >
                    <DatabaseOutlined style={{ fontSize: 10, marginRight: 2 }} />
                    {c.code}
                  </Tag>
                </Tooltip>
              ))}
              {r.hit_columns.length > 4 && (
                <span style={{ fontSize: 10.5, color: 'var(--color-text-muted)' }}>
                  +{r.hit_columns.length - 4} 字段
                </span>
              )}
            </div>
          )}
        </div>
      </TreeRowWrapper>
    ),
  })

  // Only materialize JSX for visible rows via titleRender.
  const tableIds = useMemo(() => new Set(tables.map(t => t.id)), [tables])
  const treeData = useMemo<ModelTreeNode[]>(() => mode === 'search'
    ? searchResults.filter(table => tableIds.has(table.id)).map(table => ({ key: table.id, table, match: table }))
    : browseRows.map(table => ({ key: table.id, table })), [mode, searchResults, browseRows, tableIds])

  const headerTitle =
    mode === 'search'
      ? `搜索结果（${treeData.length} / ${tables.length}）`
      : `${moduleId === null ? '数据模型' : '当前模块'}（${tables.length} 表）`

  return (
    <div
      style={{
        width,
        height: '100%',
        background: '#fff',
        borderRight: '1px solid #e0e3e8',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      {onModuleSelect && <ModuleBrowser modules={modules} selectedId={moduleId} onSelect={onModuleSelect}
        total={totalTables} rootCount={rootTableCount} />}
      <div style={{ padding: '12px 12px 8px', borderBottom: '1px solid #f0f1f3' }}>
        <div
          style={{
            fontWeight: 600,
            fontSize: 13,
            marginBottom: 8,
            color: 'var(--color-text)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>{headerTitle}</span>
          {mode === 'search' && (
            <Tag
              icon={<SearchOutlined />}
              color="blue"
              style={{ marginInlineEnd: 0, fontSize: 11 }}
            >
              列级检索
            </Tag>
          )}
        </div>
        <Input.Search
          size="small"
          placeholder="搜索表/字段名/类型/注释…（多词 AND）"
          value={query}
          onChange={e => setQuery(e.target.value)}
          allowClear
          enterButton={<SearchOutlined />}
          loading={searching}
        />
      </div>

      <div ref={listRef} className="model-tree-list" style={{ flex: 1, minHeight: 0, overflow: 'hidden', padding: '4px 8px' }}>
        {loading || (mode === 'search' && searching) ? (
          <div style={{ textAlign: 'center', padding: 24 }}>
            <Spin size="small" />
          </div>
        ) : treeData.length === 0 ? (
          mode === 'search' ? (
            <Empty
              description={searchError || `没有包含 "${query.trim()}" 的表或字段`}
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            />
          ) : (
            <Empty description="无匹配表" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          )
        ) : (
          <Tree<ModelTreeNode>
            height={Math.max(1, listHeight - 8)}
            virtual
            titleRender={node => (node.match ? renderSearchRow(node.match).title : renderBrowseRow(node.table).title) as React.ReactNode}
            treeData={treeData}
            selectedKeys={selectedId ? [selectedId] : []}
            onSelect={keys => {
              if (keys[0]) onSelect(keys[0] as string)
            }}
            blockNode
            showLine={{ showLeafIcon: false }}
            style={{ background: '#fff' }}
          />
        )}
      </div>

      <div
        style={{
          padding: '8px 12px',
          borderTop: '1px solid #f0f1f3',
          fontSize: 11,
          color: 'var(--color-text-muted)',
          display: 'flex',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <span>
          <KeyOutlined style={{ color: '#ef4444' }} /> 主键
        </span>
        <span>
          <ColumnHeightOutlined style={{ color: 'var(--color-accent)' }} /> 外键
        </span>
      </div>
    </div>
  )
})

function TreeRowWrapper({
  children,
  onClick,
}: {
  children: React.ReactNode
  onClick: () => void
}) {
  return (
    <div
      onClick={e => {
        e.stopPropagation()
        onClick()
      }}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 6,
        padding: '2px 0',
        cursor: 'pointer',
        width: '100%',
      }}
    >
      {children}
    </div>
  )
}

const TYPE_COLORS: Record<SearchTableResult['hit_types'][number], string> = {
  '表': 'cyan',
  '字段': 'purple',
  '类型': 'geekblue',
  '注释': 'magenta',
}

function HitTypes({ tags }: { tags: SearchTableResult['hit_types'] }) {
  if (!tags || tags.length === 0) return null
  return (
    <>
      {tags.map(t => (
        <Tag
          key={t}
          color={TYPE_COLORS[t] ?? 'default'}
          style={{ marginInlineEnd: 0, fontSize: 10, padding: '0 6px', lineHeight: '18px' }}
        >
          {t}
        </Tag>
      ))}
    </>
  )
}
