import React, { useState } from 'react'
import { Button, Tag, Space, Dropdown, message } from 'antd'
import type { MenuProps } from 'antd'
import {
  UploadOutlined, DatabaseOutlined, DownOutlined, DownloadOutlined, CodeOutlined,
  FileExcelOutlined, FileTextOutlined, FileZipOutlined, PartitionOutlined,
} from '@ant-design/icons'
import type { ModelDetail } from '../types'
import {
  DDL_DIALECTS, EXPORT_FORMATS,
  downloadModelDdl, downloadModelExport, exportErrorMessage,
  type DdlDialect, type ExportFormat,
} from '../api'

interface HeaderProps {
  model: ModelDetail | null
  onUploadClick: () => void
  onGoHome?: () => void
  uploadDisabled?: boolean
  onDownloadPdm?: () => void
  onDialectChange?: (d: DdlDialect) => void
  dialect?: DdlDialect
  onExport?: () => void
}

export const Header: React.FC<HeaderProps> = ({
  model, onUploadClick, onGoHome, uploadDisabled, onDownloadPdm, dialect = 'mysql', onDialectChange, onExport,
}) => {
  const [downloading, setDownloading] = useState(false)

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

  const download = async (start: (modelId: string) => Promise<void>) => {
    if (!model || downloading) return
    setDownloading(true)
    try {
      await start(model.id)
    } catch (error) {
      message.error(await exportErrorMessage(error))
    } finally {
      setDownloading(false)
    }
  }

  const exportItems: MenuProps['items'] = [
    { key: 'pdm', label: '导出 PDM', icon: <DownloadOutlined />, disabled: !onDownloadPdm, onClick: onDownloadPdm },
    { key: 'ddl', label: '导出 DDL', icon: <CodeOutlined />, onClick: () => download(id => downloadModelDdl(id, dialect)) },
    { type: 'divider' },
    ...EXPORT_FORMATS.map(format => ({
      key: format.value,
      label: `快捷导出全库 · ${format.label}`,
      icon: fmtIconFor(format.value),
      onClick: () => download(id => downloadModelExport(id, format.value)),
    })),
  ]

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

      {model && (
        <Space size={8} wrap={false}>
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
          <Dropdown.Button
            type="primary"
            icon={<DownOutlined aria-label="快捷导出" />}
            onClick={onExport}
            menu={{ items: exportItems }}
            trigger={['click']}
            loading={downloading}
            disabled={downloading}
          >
            导出…
          </Dropdown.Button>
        </Space>
      )}

      <Button
        type="primary"
        icon={<UploadOutlined />}
        onClick={onUploadClick}
        disabled={uploadDisabled}
      >
        上传 PDM
      </Button>
    </header>
  )
}
