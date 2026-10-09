import React, { useEffect, useState } from 'react'
import {
  Descriptions, Tag, Table, Empty, Spin, Divider, Tooltip,
  Button, Dropdown, Space, message,
  Radio,
} from 'antd'
import type { MenuProps } from 'antd'
import {
  KeyOutlined, LinkOutlined, ArrowRightOutlined, CheckOutlined, MinusOutlined,
  CodeOutlined, CopyOutlined, DownloadOutlined,
  FileTextOutlined,
} from '@ant-design/icons'
import type { TableDetail, ColumnData, ModelDetail } from '../types'
import { TableNotesReader } from './NotesReader'
import {
  DDL_DIALECTS, fetchTableDdl, type DdlDialect,
} from '../api'

interface InspectorProps {
  table: TableDetail | null
  loading?: boolean
  width?: number
  modelId?: string | null
  dialect?: DdlDialect
  onDialectChange?: (d: DdlDialect) => void
  onExport?: (tableId: string) => void
  model?: ModelDetail | null
}

export const Inspector = React.memo(function Inspector({
  table, loading, width = 380,
  modelId, dialect = 'mysql', onDialectChange, onExport, model,
}: InspectorProps) {
  const [tab, setTab] = useState<'structure' | 'notes'>('structure')
  const [columnId, setColumnId] = useState<string>()
  const [readerVersion, setReaderVersion] = useState(0)
  const openColumnNotes = (id: string) => {
    setColumnId(id)
    setReaderVersion(n => n + 1)
    setTab('notes')
  }
  if (loading) {
    return (
      <div style={{
        width: width, height: '100%', background: '#fff', borderLeft: '1px solid #e0e3e8',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexShrink: 0,
      }}>
        <Spin />
      </div>
    )
  }

  if (!table) {
    return (
      <div style={{
        width: width, height: '100%', background: '#fff', borderLeft: '1px solid #e0e3e8',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexShrink: 0,
      }}>
        <Empty
          description={
            <span style={{ color: 'var(--color-text-muted)' }}>选择一张表查看详情</span>
          }
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          styles={{ image: { opacity: 0.6 } }}
        />
      </div>
    )
  }

  const pkCount = table.columns.filter(c => c.is_pk).length
  const fkCount = table.references_out.length

  const columnColumns = [
    {
      title: '列名',
      dataIndex: 'code',
      key: 'code',
      width: '32%',
      render: (code: string, record: ColumnData) => (
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {record.is_pk && (
            <Tooltip title="主键">
              <KeyOutlined style={{ color: '#ef4444', fontSize: 12 }} />
            </Tooltip>
          )}
          <span style={{ fontWeight: record.is_pk ? 600 : 400, fontFamily: 'monospace', fontSize: 12 }}>
            {code}
          </span>
          {model && (record.has_notes || record.comment) && <Tooltip title="查看字段注释与 Notes"><Button
            size="small" type="text" icon={<FileTextOutlined />} aria-label={`查看字段 ${code} 的备注`}
            onClick={() => openColumnNotes(record.id)} /></Tooltip>}
        </span>
      ),
    },
    {
      title: '名称',
      dataIndex: 'name',
      key: 'name',
      width: '24%',
      render: (name: string) => (
        <span style={{ fontSize: 12, color: 'var(--color-text)' }}>
          {name}
        </span>
      ),
    },
    {
      title: '类型',
      dataIndex: 'data_type',
      key: 'data_type',
      width: '28%',
      render: (type: string) => (
        <span style={{ color: 'var(--color-text-muted)', fontFamily: 'monospace', fontSize: 11 }}>
          {type}
        </span>
      ),
    },
    {
      title: '非空',
      dataIndex: 'nullable',
      key: 'nullable',
      width: '16%',
      align: 'center' as const,
      render: (nullable: boolean) => (
        <Tooltip title={nullable ? '允许为空' : '不允许为空'}>
          {!nullable ? (
            <CheckOutlined style={{ color: 'var(--color-success)', fontSize: 13 }} />
          ) : (
            <MinusOutlined style={{ color: 'var(--color-text-muted)', fontSize: 12, opacity: 0.4 }} />
          )}
        </Tooltip>
      ),
    },
  ]

  return (
    <div style={{
      width: width,
      height: '100%',
      background: '#fff',
      borderLeft: '1px solid #e0e3e8',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      flexShrink: 0,
    }}>
      {/* 表头信息 */}
      <div style={{ padding: '12px 16px', borderBottom: '1px solid #f0f1f3' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 2 }}>
          <strong style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', fontSize: 15 }}>{table.code}</strong>
          {onExport && <Button size="small" icon={<DownloadOutlined />} onClick={() => onExport(table.id)}>导出此表</Button>}
        </div>
        <div style={{ color: 'var(--color-text-muted)', fontSize: 12 }}>
          {table.name}
        </div>
      </div>

      {model && <div className="inspector-notes-tabs">
        <Radio.Group size="small" value={tab} optionType="button" buttonStyle="solid" onChange={e => { setTab(e.target.value); setColumnId(undefined) }}
          options={[{ value: 'structure', label: '结构' }, { value: 'notes', label: `备注${table.notes_count ? ` · ${table.notes_count} 条 Notes` : ''}` }]} />
      </div>}
      <div style={{ flex: 1, overflow: 'auto', padding: '12px 16px' }}>
        {tab === 'notes' && model ? <TableNotesReader key={`${table.id}:${readerVersion}`} model={model} tableId={table.id} initialColumnId={columnId} /> : <>
        {/* 基本信息 */}
        {table.comment && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--color-text-muted)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              注释
            </div>
            <div style={{ fontSize: 12, lineHeight: 1.6, color: 'var(--color-text)' }}>
              {table.comment}
            </div>
          </div>
        )}

        {/* 统计 */}
        <div className="table-module-path" title={table.module || '根目录表'}>所属模块：{table.module || '根目录表'}</div>
        <Descriptions size="small" column={2} style={{ marginBottom: 12 }}>
          <Descriptions.Item label="字段数" labelStyle={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
            <span style={{ fontSize: 12 }}>{table.columns.length}</span>
          </Descriptions.Item>
          <Descriptions.Item label="主键" labelStyle={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
            <span style={{ fontSize: 12 }}>{pkCount}</span>
          </Descriptions.Item>
          <Descriptions.Item label="索引" labelStyle={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
            <span style={{ fontSize: 12 }}>{table.indexes.length}</span>
          </Descriptions.Item>
          <Descriptions.Item label="外键" labelStyle={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
            <span style={{ fontSize: 12 }}>{fkCount}</span>
          </Descriptions.Item>
        </Descriptions>

        <Divider style={{ margin: '8px 0' }} />

        {/* 字段列表 */}
        <div style={{ fontSize: 11, color: 'var(--color-text-muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 }}>
          字段
        </div>
        <Table
          key={table.id}
          dataSource={table.columns}
          columns={columnColumns}
          rowKey="id"
          size="small"
          pagination={table.columns.length > 100 ? { pageSize: 50, showSizeChanger: false } : false}
          style={{ marginBottom: 12 }}
        />

        {/* 外键引用 (出) */}
        {table.references_out.length > 0 && (
          <>
            <Divider style={{ margin: '8px 0' }} />
            <div style={{ fontSize: 11, color: 'var(--color-text-muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              <LinkOutlined /> 外键引用 ({table.references_out.length})
            </div>
            {table.references_out.map(ref => (
              <div key={ref.id} style={{
                background: '#f8f9fb',
                borderRadius: 6,
                padding: '8px 10px',
                marginBottom: 6,
                fontSize: 12,
              }}>
                <div style={{ fontWeight: 500, marginBottom: 4 }}>{ref.name}</div>
                <div style={{ color: 'var(--color-text-muted)' }}>
                  {ref.joins.map((j, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span style={{ fontFamily: 'monospace' }}>{j.column}</span>
                      <ArrowRightOutlined style={{ fontSize: 10 }} />
                      <span style={{ fontFamily: 'monospace' }}>{ref.target_table}.{j.target_column}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}

        {/* 被引用 (入) */}
        {table.references_in.length > 0 && (
          <>
            <Divider style={{ margin: '8px 0' }} />
            <div style={{ fontSize: 11, color: 'var(--color-text-muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              <ArrowRightOutlined /> 被引用 ({table.references_in.length})
            </div>
            {table.references_in.map(ref => (
              <div key={ref.id} style={{
                background: '#f8f9fb',
                borderRadius: 6,
                padding: '8px 10px',
                marginBottom: 6,
                fontSize: 12,
              }}>
                <div style={{ fontWeight: 500, marginBottom: 4 }}>{ref.name}</div>
                <div style={{ color: 'var(--color-text-muted)' }}>
                  <span style={{ fontFamily: 'monospace' }}>{ref.source_table}</span>
                  {ref.joins.map((j, i) => (
                    <span key={i} style={{ marginLeft: 8 }}>
                      <span style={{ fontFamily: 'monospace' }}>{j.target_column}</span>
                      <ArrowRightOutlined style={{ fontSize: 10, margin: '0 4px' }} />
                      <span style={{ fontFamily: 'monospace' }}>{j.column}</span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}

        {/* 索引 */}
        {table.indexes.length > 0 && (
          <>
            <Divider style={{ margin: '8px 0' }} />
            <div style={{ fontSize: 11, color: 'var(--color-text-muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              索引 ({table.indexes.length})
            </div>
            {table.indexes.map(idx => (
              <div key={idx.id} style={{
                background: '#f8f9fb',
                borderRadius: 6,
                padding: '6px 10px',
                marginBottom: 4,
                fontSize: 12,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}>
                <span style={{ fontWeight: 500 }}>{idx.name}</span>
                {idx.unique && <Tag color="orange" style={{ fontSize: 10, padding: '0 4px', margin: 0 }}>UNIQUE</Tag>}
                <span style={{ color: 'var(--color-text-muted)', fontFamily: 'monospace', fontSize: 11 }}>
                  ({idx.columns.join(', ')})
                </span>
              </div>
            ))}
          </>
        )}

        {/* DDL 预览 */}
        <Divider style={{ margin: '12px 0' }} />
        <TableDdlBlock
          table={table}
          dialect={dialect}
          onDialectChange={onDialectChange}
        />
        </>}
      </div>
    </div>
  )
})

// ---------------- 单表 DDL 预览 / 复制 / 下载 ----------------

const ddlCache = new WeakMap<TableDetail, Map<DdlDialect, string>>()

function TableDdlBlock(props: {
  table: TableDetail
  dialect: DdlDialect
  onDialectChange?: (d: DdlDialect) => void
}) {
  const { table, dialect, onDialectChange } = props
  const { id: tableId, code: tableCode } = table
  const [sql, setSql] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const cached = ddlCache.get(table)?.get(dialect)
    setCopied(false)
    if (cached !== undefined) {
      setSql(cached)
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setSql(null)
    fetchTableDdl(tableId, dialect, controller.signal).then(text => {
      if (controller.signal.aborted) return
      let cache = ddlCache.get(table)
      if (!cache) {
        cache = new Map()
        ddlCache.set(table, cache)
      }
      cache.set(dialect, text)
      setSql(text)
    }).catch(error => {
      if (controller.signal.aborted) return
      const detail = error?.response?.data?.detail || error?.message || '获取 DDL 失败'
      message.error(detail)
      setSql('-- 获取 DDL 失败：' + detail)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [table, tableId, dialect])

  const copy = async () => {
    if (!sql) return
    try {
      await navigator.clipboard.writeText(sql)
      setCopied(true)
      message.success('DDL 已复制到剪贴板')
      setTimeout(() => setCopied(false), 1800)
    } catch {
      message.error('复制失败，请手动选中内容复制')
    }
  }

  const downloadThis = () => {
    if (!sql) return
    const blob = new Blob([sql], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${tableCode}_${dialect}.sql`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const dialectItems: MenuProps['items'] = DDL_DIALECTS.map(d => ({
    key: d.value,
    label: d.label,
  }))

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <div style={{
          fontSize: 11, color: 'var(--color-text-muted)',
          textTransform: 'uppercase', letterSpacing: 0.5,
          display: 'flex', alignItems: 'center', gap: 4,
        }}>
          <CodeOutlined /> DDL
        </div>
        <div style={{ flex: 1 }} />
        <Space size={4}>
          <Dropdown
            menu={{
              items: dialectItems,
              selectedKeys: [dialect],
              onClick: ({ key }) => onDialectChange?.(key as DdlDialect),
            }}
            trigger={['click']}
          >
            <Button size="small" type="text">
              {DDL_DIALECTS.find(d => d.value === dialect)?.label ?? dialect}
            </Button>
          </Dropdown>
          <Button size="small" type="text" icon={<CopyOutlined />} onClick={copy} disabled={!sql}>
            {copied ? '已复制' : '复制'}
          </Button>
          <Button size="small" type="text" icon={<DownloadOutlined />} onClick={downloadThis} disabled={!sql}>
            下载
          </Button>
        </Space>
      </div>
      <pre style={{
        margin: 0,
        padding: '10px 12px',
        background: '#0f172a',
        color: '#e2e8f0',
        borderRadius: 6,
        fontSize: 11.5,
        lineHeight: 1.55,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        maxHeight: 360,
        overflow: 'auto',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
      }}>
        {loading ? <span style={{ opacity: 0.6 }}>生成中…</span> : (sql ?? '')}
      </pre>
    </div>
  )
}
