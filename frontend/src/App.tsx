import React, { useState, useCallback, useRef, useEffect } from 'react'
import { ConfigProvider, App as AntdApp, Button, Tooltip } from 'antd'
import { MenuFoldOutlined, MenuUnfoldOutlined, RightOutlined, LeftOutlined } from '@ant-design/icons'
import zhCN from 'antd/locale/zh_CN'
import { Header } from './components/Header'
import { UploadZone } from './components/UploadZone'
import { ModelTree } from './components/ModelTree'
import { ERDiagram } from './components/ERDiagram'
import { Inspector } from './components/Inspector'
import { uploadPdm, loadSamplePdm, getModel, getTable, getGraph, type DdlDialect } from './api'
import type { ModelDetail, TableDetail, ERGraph } from './types'

type View = 'er' | 'list'

// 拖拽调整宽度 hook
function useResize(onResize: (delta: number) => void) {
  const [isResizing, setIsResizing] = useState(false)
  const startPos = useRef(0)

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    startPos.current = e.clientX
    setIsResizing(true)
  }, [])

  useEffect(() => {
    if (!isResizing) return
    const handleMouseMove = (e: MouseEvent) => {
      const delta = e.clientX - startPos.current
      startPos.current = e.clientX
      onResize(delta)
    }
    const handleMouseUp = () => setIsResizing(false)
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [isResizing, onResize])

  return { isResizing, handleMouseDown }
}

const AppContent: React.FC = () => {
  const { message } = AntdApp.useApp()
  const [model, setModel] = useState<ModelDetail | null>(null)
  const [graph, setGraph] = useState<ERGraph | null>(null)
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null)
  const [tableDetail, setTableDetail] = useState<TableDetail | null>(null)
  const [uploading, setUploading] = useState(false)
  const [tableLoading, setTableLoading] = useState(false)
  const [view, setView] = useState<View>('er')
  const [leftOpen, setLeftOpen] = useState(true)
  const [rightOpen, setRightOpen] = useState(true)
  const [leftWidth, setLeftWidth] = useState(260)
  const [rightWidth, setRightWidth] = useState(380)
  const [dialect, setDialect] = useState<DdlDialect>('mysql')

  const leftResize = useResize((delta) => {
    setLeftWidth(w => Math.min(Math.max(w + delta, 220), 500))
  })
  const rightResize = useResize((delta) => {
    setRightWidth(w => Math.min(Math.max(w - delta, 280), 600))
  })

  const handleUpload = useCallback(async (file: File) => {
    setUploading(true)
    try {
      const res = await uploadPdm(file)
      const [modelDetail, erGraph] = await Promise.all([
        getModel(res.model_id),
        getGraph(res.model_id),
      ])
      setModel(modelDetail)
      setGraph(erGraph)
      setSelectedTableId(null)
      setTableDetail(null)
      message.success(`解析成功：${res.summary.tables} 张表、${res.summary.columns} 个字段、${res.summary.references} 条关系`)
    } catch (err: any) {
      const errMsg = err?.response?.data?.detail || err?.message || '上传失败'
      message.error(errMsg)
    } finally {
      setUploading(false)
    }
  }, [message])

  const handleLoadSample = useCallback(async () => {
    setUploading(true)
    try {
      const res = await loadSamplePdm()
      const [modelDetail, erGraph] = await Promise.all([
        getModel(res.model_id),
        getGraph(res.model_id),
      ])
      setModel(modelDetail)
      setGraph(erGraph)
      setSelectedTableId(null)
      setTableDetail(null)
      message.success(`示例模型加载成功：${res.summary.tables} 张表`)
    } catch (err: any) {
      const errMsg = err?.response?.data?.detail || err?.message || '加载示例模型失败'
      message.error(errMsg)
    } finally {
      setUploading(false)
    }
  }, [message])

  const handleSelectTable = useCallback(async (tableId: string) => {
    setSelectedTableId(tableId)
    if (!tableId) {
      setTableDetail(null)
      return
    }
    setTableLoading(true)
    try {
      const detail = await getTable(tableId)
      setTableDetail(detail)
    } catch {
      message.error('获取表详情失败')
    } finally {
      setTableLoading(false)
    }
  }, [message])

  const handleReset = useCallback(() => {
    setModel(null)
    setGraph(null)
    setSelectedTableId(null)
    setTableDetail(null)
  }, [])

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Header
        model={model}
        onUploadClick={handleReset}
        onGoHome={handleReset}
        dialect={dialect}
        onDialectChange={setDialect}
      />

          {!model ? (
            <UploadZone onUpload={handleUpload} onLoadSample={handleLoadSample} loading={uploading} />
          ) : (
            <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
              {/* 左侧栏包装 — 包含 ModelTree、拖拽条、折叠按钮 */}
              <div style={{
                position: 'relative',
                width: leftOpen ? leftWidth : 0,
                height: '100%',
                flexShrink: 0,
                transition: 'width 0.2s ease',
              }}>
                {leftOpen && (
                  <ModelTree
                    tables={model.tables}
                    selectedId={selectedTableId}
                    onSelect={handleSelectTable}
                    width={leftWidth}
                    modelId={model.id}
                  />
                )}

                {/* 左侧拖拽条 — 贴在 wrapper 右边缘 */}
                {leftOpen && (
                  <div
                    onMouseDown={leftResize.handleMouseDown}
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      right: -2,
                      width: 4,
                      cursor: 'col-resize',
                      background: leftResize.isResizing ? 'var(--color-brand)' : 'transparent',
                      zIndex: 10,
                    }}
                  >
                    <div style={{
                      position: 'absolute',
                      left: -2,
                      top: 0,
                      bottom: 0,
                      width: 8,
                    }} />
                  </div>
                )}

                {/* 左侧折叠按钮 — 贴在 wrapper 右边缘 */}
                <Tooltip title={leftOpen ? '收起左侧栏' : '展开左侧栏'} placement="right">
                  <Button
                    type="text"
                    size="small"
                    icon={leftOpen ? <MenuFoldOutlined /> : <MenuUnfoldOutlined />}
                    onClick={() => setLeftOpen(!leftOpen)}
                    style={{
                      position: 'absolute',
                      right: -10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      zIndex: 20,
                      background: '#fff',
                      border: '1px solid #e0e3e8',
                      borderRadius: '0 6px 6px 0',
                      borderLeft: 'none',
                      width: 20,
                      height: 40,
                      padding: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: '1px 0 4px rgba(0,0,0,0.04)',
                    }}
                  />
                </Tooltip>
              </div>

              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                {/* 视图切换 Tab */}
                <div style={{
                  height: 40,
                  background: '#fff',
                  borderBottom: '1px solid #e0e3e8',
                  display: 'flex',
                  alignItems: 'stretch',
                  padding: '0 12px',
                  gap: 4,
                  flexShrink: 0,
                }}>
                  <div
                    onClick={() => setView('er')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      padding: '0 16px',
                      fontSize: 13,
                      cursor: 'pointer',
                      borderBottom: view === 'er' ? '2px solid var(--color-brand)' : '2px solid transparent',
                      color: view === 'er' ? 'var(--color-brand)' : 'var(--color-text-muted)',
                      fontWeight: view === 'er' ? 500 : 400,
                    }}
                  >
                    ER 图
                  </div>
                  <div
                    onClick={() => setView('list')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      padding: '0 16px',
                      fontSize: 13,
                      cursor: 'pointer',
                      borderBottom: view === 'list' ? '2px solid var(--color-brand)' : '2px solid transparent',
                      color: view === 'list' ? 'var(--color-brand)' : 'var(--color-text-muted)',
                      fontWeight: view === 'list' ? 500 : 400,
                    }}
                  >
                    表列表
                  </div>
                </div>

                {view === 'er' ? (
                  <ERDiagram
                    graph={graph}
                    selectedTableId={selectedTableId}
                    onNodeClick={handleSelectTable}
                  />
                ) : (
                  <TableListView
                    tables={model.tables}
                    selectedId={selectedTableId}
                    onSelect={handleSelectTable}
                  />
                )}
              </div>

              {/* 右侧栏包装 — 包含 Inspector、拖拽条、折叠按钮 */}
              <div style={{
                position: 'relative',
                width: rightOpen ? rightWidth : 0,
                height: '100%',
                flexShrink: 0,
                transition: 'width 0.2s ease',
              }}>
                {/* 右侧拖拽条 — 贴在 wrapper 左边缘 */}
                {rightOpen && (
                  <div
                    onMouseDown={rightResize.handleMouseDown}
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: -2,
                      width: 4,
                      cursor: 'col-resize',
                      background: rightResize.isResizing ? 'var(--color-brand)' : 'transparent',
                      zIndex: 10,
                    }}
                  >
                    <div style={{
                      position: 'absolute',
                      left: -3,
                      top: 0,
                      bottom: 0,
                      width: 10,
                    }} />
                  </div>
                )}

                {/* 右侧折叠按钮 — 贴在 wrapper 左边缘 */}
                <Tooltip title={rightOpen ? '收起右侧栏' : '展开右侧栏'} placement="left">
                  <Button
                    type="text"
                    size="small"
                    icon={rightOpen ? <RightOutlined /> : <LeftOutlined />}
                    onClick={() => setRightOpen(!rightOpen)}
                    style={{
                      position: 'absolute',
                      left: -10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      zIndex: 20,
                      background: '#fff',
                      border: '1px solid #e0e3e8',
                      borderRadius: '6px 0 0 6px',
                      borderRight: 'none',
                      width: 20,
                      height: 40,
                      padding: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: '-1px 0 4px rgba(0,0,0,0.04)',
                    }}
                  />
                </Tooltip>

                {rightOpen && (
                  <Inspector
                    table={tableDetail}
                    loading={tableLoading}
                    width={rightWidth}
                    modelId={model?.id ?? null}
                    dialect={dialect}
                    onDialectChange={setDialect}
                  />
                )}
              </div>
            </div>
          )}
        </div>
  )
}

// 简单的表列表视图组件
const TableListView: React.FC<{
  tables: ModelDetail['tables']
  selectedId: string | null
  onSelect: (id: string) => void
}> = ({ tables, selectedId, onSelect }) => {
  return (
    <div style={{ flex: 1, overflow: 'auto', padding: 16, background: '#fafbfc' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
        {tables.map(t => (
          <div
            key={t.id}
            onClick={() => onSelect(t.id)}
            style={{
              background: '#fff',
              border: `1px solid ${t.id === selectedId ? 'var(--color-brand)' : '#e0e3e8'}`,
              borderRadius: 8,
              padding: '12px 16px',
              cursor: 'pointer',
              transition: 'border-color 0.15s, box-shadow 0.15s',
              boxShadow: t.id === selectedId ? '0 0 0 2px var(--color-brand-soft)' : 'none',
            }}
            onMouseEnter={e => {
              if (t.id !== selectedId) (e.currentTarget as HTMLDivElement).style.borderColor = 'var(--color-accent)'
            }}
            onMouseLeave={e => {
              if (t.id !== selectedId) (e.currentTarget as HTMLDivElement).style.borderColor = '#e0e3e8'
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 13, fontFamily: 'monospace', marginBottom: 4 }}>
              {t.code}
            </div>
            <div style={{ color: 'var(--color-text-muted)', fontSize: 12, marginBottom: 8 }}>
              {t.name}
            </div>
            <div style={{ display: 'flex', gap: 8, fontSize: 11 }}>
              <span style={{ color: 'var(--color-text-muted)' }}>{t.column_count} 字段</span>
              {t.comment && (
                <span style={{ color: 'var(--color-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 120 }}>
                  {t.comment}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

const App: React.FC = () => {
  return (
    <ConfigProvider locale={zhCN} theme={{
      token: {
        colorPrimary: '#6d28d9',
        borderRadius: 8,
        fontSize: 14,
      },
    }}>
      <AntdApp>
        <AppContent />
      </AntdApp>
    </ConfigProvider>
  )
}

export default App
