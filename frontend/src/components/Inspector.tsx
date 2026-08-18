import React from 'react'
import { Descriptions, Tag, Table, Empty, Spin, Divider, Tooltip } from 'antd'
import { KeyOutlined, LinkOutlined, ArrowRightOutlined, CheckOutlined, MinusOutlined } from '@ant-design/icons'
import type { TableDetail, ColumnData } from '../types'

interface InspectorProps {
  table: TableDetail | null
  loading?: boolean
  width?: number
}

export const Inspector: React.FC<InspectorProps> = ({ table, loading, width = 380 }) => {
  if (loading) {
    return (
      <div style={{
        width: width, background: '#fff', borderLeft: '1px solid #e0e3e8',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <Spin />
      </div>
    )
  }

  if (!table) {
    return (
      <div style={{
        width: width, background: '#fff', borderLeft: '1px solid #e0e3e8',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <Empty description="选择一张表查看详情" image={Empty.PRESENTED_IMAGE_SIMPLE} />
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
      background: '#fff',
      borderLeft: '1px solid #e0e3e8',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      flexShrink: 0,
    }}>
      {/* 表头信息 */}
      <div style={{ padding: '12px 16px', borderBottom: '1px solid #f0f1f3' }}>
        <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 2 }}>
          {table.code}
        </div>
        <div style={{ color: 'var(--color-text-muted)', fontSize: 12 }}>
          {table.name}
        </div>
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: '12px 16px' }}>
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
          dataSource={table.columns}
          columns={columnColumns}
          rowKey="id"
          size="small"
          pagination={false}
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
      </div>
    </div>
  )
}
