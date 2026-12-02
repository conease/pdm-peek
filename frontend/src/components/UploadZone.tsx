import React from 'react'
import { Upload, Typography, Card, Button, Divider, message } from 'antd'
import type { PdmDraft } from '../pdmDraft'
import { InboxOutlined, FileTextOutlined, ExperimentOutlined } from '@ant-design/icons'

const { Dragger } = Upload
const { Title, Text } = Typography

interface UploadZoneProps {
  onUpload: (file: File) => void
  onLoadSample: () => void
  loading: boolean
  saved: PdmDraft | null
  onResume: () => void
  conflict: boolean
}

export const UploadZone: React.FC<UploadZoneProps> = ({ onUpload, onLoadSample, loading, saved, onResume, conflict }) => {
  const handleLoadSample = async () => {
    try {
      onLoadSample()
    } catch (e: any) {
      const msg = e?.message || '加载示例模型失败'
      message.error(msg)
    }
  }

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 'calc(100vh - 56px)',
      padding: 24,
    }}>
      <Card style={{ maxWidth: 560, width: '100%' }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div style={{
            width: 64, height: 64, borderRadius: 16,
            background: 'var(--color-brand-soft)',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            marginBottom: 16,
          }}>
            <FileTextOutlined style={{ fontSize: 28, color: 'var(--color-brand)' }} />
          </div>
          <Title level={3} style={{ marginBottom: 8 }}>上传 PDM 文件</Title>
          <Text type="secondary">
            拖拽或点击上传 PowerDesigner .pdm 文件，PDM-PEEK 将自动解析并可视化展示数据模型
          </Text>
        </div>

        {(saved || conflict) && <section className="pdm-resume">
          {saved && <><Text strong>{saved.filename}</Text>
            <Text type="secondary">保存于 {new Date(saved.savedAt).toLocaleString()}</Text></>}
          {conflict && <Text type="warning">另一标签页已更新草稿</Text>}
          <Button type="primary" disabled={loading} onClick={onResume}>{conflict ? '重新载入最近草稿' : '继续上次编辑'}</Button>
        </section>}

        <Dragger
          accept=".pdm"
          multiple={false}
          disabled={loading}
          showUploadList={false}
          beforeUpload={(file) => {
            onUpload(file as unknown as File)
            return false
          }}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">
            {loading ? '正在解析...' : '点击或拖拽文件到此区域上传'}
          </p>
          <p className="ant-upload-hint">
            支持 XML 格式的 PowerDesigner .pdm 文件，最大 50 MiB
          </p>
        </Dragger>

        <Divider plain style={{ margin: '16px 0' }}>
          <Text type="secondary" style={{ fontSize: 12 }}>或</Text>
        </Divider>

        <div style={{ textAlign: 'center' }}>
          <Button
            type="default"
            icon={<ExperimentOutlined />}
            onClick={handleLoadSample}
            loading={loading}
            block
          >
            加载示例数据（电商平台模型）
          </Button>
        </div>

        <div style={{ marginTop: 16, textAlign: 'center' }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            最近一份草稿保存在此浏览器，可在服务重启后恢复
          </Text>
        </div>
      </Card>
    </div>
  )
}
