import React from 'react'
import { Button, Tag, Space } from 'antd'
import { UploadOutlined, DatabaseOutlined } from '@ant-design/icons'
import type { ModelDetail } from '../types'

interface HeaderProps {
  model: ModelDetail | null
  onUploadClick: () => void
  onReset: () => void
}

export const Header: React.FC<HeaderProps> = ({ model, onUploadClick, onReset }) => {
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
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{
          width: 32, height: 32, borderRadius: 8,
          background: 'var(--color-brand)', color: '#fff',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontWeight: 700, fontSize: 16,
        }}>
          P
        </div>
        <span style={{ fontWeight: 600, fontSize: 16 }}>PDM Viewer</span>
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

      <Button
        type="primary"
        icon={<UploadOutlined />}
        onClick={onUploadClick}
      >
        上传 PDM
      </Button>
      {model && (
        <Button onClick={onReset}>重置</Button>
      )}
    </header>
  )
}
