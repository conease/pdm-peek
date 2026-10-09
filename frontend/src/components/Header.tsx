import React, { useState } from 'react'
import { Button, Tag, Space, Dropdown, Tooltip, message, Spin } from 'antd'
import type { MenuProps } from 'antd'
import {
  UploadOutlined, DatabaseOutlined, DownloadOutlined, CodeOutlined,
  FileExcelOutlined, FileTextOutlined, FileZipOutlined, PartitionOutlined,
} from '@ant-design/icons'
import type { ModelDetail } from '../types'
import {
  DDL_DIALECTS, EXPORT_FORMATS,
  downloadModelDdl, downloadModelExport,
  type DdlDialect, type ExportFormat,
} from '../api'

interface HeaderProps {
  model: ModelDetail | null
  onUploadClick: () => void
  onGoHome?: () => void
  onDialectChange?: (d: DdlDialect) => void
  dialect?: DdlDialect
  onExport?: () => void
}

export const Header: React.FC<HeaderProps> = ({
  model, onUploadClick, onGoHome, dialect = 'mysql', onDialectChange, onExport,
}) => {
  const [loading, setLoading] = useState<string | null>(null)
  const hasModel = Boolean(model)

  const ddlItems: MenuProps['items'] = DDL_DIALECTS.map(d => ({
    key: d.value,
    label: d.label,
  }))

  const fmtIconFor = (fmt: ExportFormat) => {
    if (fmt === 'xlsx') return <FileExcelOutlined style={{ color: '#1d6f42' }} />
    if (fmt === 'csv') return <FileZipOutlined style={{ color: '#8a5a00' }} />
    if (fmt === 'md') return <FileTextOutlined style={{ color: '#0969da' }} />
    return <PartitionOutlined style={{ color: '#7c3aed' }} />
  }

  const exportItems: MenuProps['items'] = EXPORT_FORMATS.map(f => ({
    key: f.value,
    label: (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {fmtIconFor(f.value)}
        <span>快捷导出全库 · {f.label}</span>
      </div>
    ),
  }))

  const wrapBusy = async (key: string, fn: () => Promise<void>) => {
    if (!model) return
    setLoading(key)
    try {
      await fn()
    } catch (e: any) {
      const msg = e?.response?.data?.detail || e?.message || '操作失败'
      message.error(msg)
    } finally {
      setLoading(null)
    }
  }

  const ddlKey = `ddl-${dialect}`
  const activeDialectLabel = DDL_DIALECTS.find(d => d.value === dialect)?.label ?? 'MySQL 8.x'

  return (
    <header style={{
      height: 56,
      background: '#fff',
      borderBottom: '1px solid #e0e3e8',
      display: 'flex',
      alignItems: 'center',
      padding: '0 20px',
      gap: 16,
      flexShrink: 0,
    }}>
      <div
        onClick={onGoHome}
        title="返回首页"
        style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: onGoHome ? 'pointer' : 'default', userSelect: 'none' }}
      >
        <div style={{
          width: 32, height: 32, borderRadius: 8,
          background: 'var(--color-brand)', color: '#fff',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontWeight: 700, fontSize: 16,
        }}>
          P
        </div>
        <span style={{ fontWeight: 700, fontSize: 18, letterSpacing: 0.2 }}>PDM-PEEK</span>
      </div>

      {model && (
        <>
          <div style={{ height: 24, width: 1, background: '#e0e3e8' }} />
          <Space size={8}>
            <DatabaseOutlined style={{ color: 'var(--color-text-muted)' }} />
            <span style={{ fontWeight: 500 }}>{model.name}</span>
            <Tag color="purple">{model.dbms}</Tag>
          </Space>
          <Space size={4} style={{ marginLeft: 8 }}>
            <Tag>{model.summary.tables} 表</Tag>
            <Tag>{model.summary.columns} 列</Tag>
            <Tag>{model.summary.references} 关系</Tag>
          </Space>
        </>
      )}

      <div style={{ flex: 1 }} />

      {hasModel && (
        <Space size={8} wrap={false}>
          {/* DDL 下载：左边选择方言 (下拉) + 右边按钮 (下载) */}
          <Dropdown
            menu={{
              items: ddlItems,
              selectedKeys: [dialect],
              onClick: ({ key }) => onDialectChange?.(key as DdlDialect),
            }}
            trigger={['click']}
          >
            <Button icon={<CodeOutlined />}>
              DDL · {activeDialectLabel}
            </Button>
          </Dropdown>
          <Tooltip title={`下载整库 DDL（${activeDialectLabel}）`}>
            <Button
              icon={loading === ddlKey ? <Spin size="small" /> : <DownloadOutlined />}
              onClick={() => wrapBusy(ddlKey, () => downloadModelDdl(model!.id, dialect))}
              disabled={!hasModel || (loading !== null && loading !== ddlKey)}
            >
              下载全库 SQL
            </Button>
          </Tooltip>

          {/* 全格式导出 */}
          <Dropdown.Button
            type="primary"
            onClick={onExport}
            menu={{
              items: exportItems,
              onClick: ({ key }) => wrapBusy(`exp-${key}`, () =>
                downloadModelExport(model!.id, key as ExportFormat)
              ),
            }}
            trigger={['click']}
            disabled={!hasModel || loading !== null}
          >
            导出…
          </Dropdown.Button>
        </Space>
      )}

      <Button
        type="primary"
        icon={<UploadOutlined />}
        onClick={onUploadClick}
      >
        上传 PDM
      </Button>
    </header>
  )
}
