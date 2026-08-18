import React from 'react'
import { Upload, Typography, Card, Button, Divider } from 'antd'
import { InboxOutlined, FileTextOutlined, ExperimentOutlined } from '@ant-design/icons'

const { Dragger } = Upload
const { Title, Text } = Typography

interface UploadZoneProps {
  onUpload: (file: File) => void
  loading: boolean
}

export const UploadZone: React.FC<UploadZoneProps> = ({ onUpload, loading }) => {
  const handleLoadSample = async () => {
    try {
      const res = await fetch('/api/v1/pdm/sample')
      const text = await res.text()
      const file = new File([text], 'sample.pdm', { type: 'application/xml' })
      onUpload(file)
    } catch {
      // 忽略错误，父组件会处理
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
            拖拽或点击上传 PowerDesigner .pdm 文件，系统将自动解析并可视化展示数据模型
          </Text>
        </div>

        <Dragger
          accept=".pdm"
          multiple={false}
          disabled={loading}
          showUploadList={false}
          beforeUpload={(file) => {
            onUpload(file)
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
            支持 PowerDesigner 12/15/16/17 版本导出的 .pdm 文件，最大 50MB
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
            文件仅在内存中处理，服务重启后数据不保留
          </Text>
        </div>
      </Card>
    </div>
  )
}
