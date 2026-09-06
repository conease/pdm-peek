import React, { useState, useCallback, useRef, useEffect } from 'react'
import { ConfigProvider, App as AntdApp, Button, Tooltip, Spin } from 'antd'
import { MenuFoldOutlined, MenuUnfoldOutlined, RightOutlined, LeftOutlined } from '@ant-design/icons'
import zhCN from 'antd/locale/zh_CN'
import { Header } from './components/Header'
import { UploadZone } from './components/UploadZone'
import { ModelTree } from './components/ModelTree'
const ERDiagram = React.lazy(() => import('./components/ERDiagram').then(module => ({ default: module.ERDiagram })))
import { Inspector } from './components/Inspector'
import { TableListView } from './components/TableListView'
import { LARGE_MODEL_TABLES, LARGE_MODEL_EDGES } from './graph/layoutTypes'
import { uploadPdm, loadSamplePdm, getModel, getTable, getGraph, type DdlDialect } from './api'
import type { ModelDetail, TableDetail, ERGraph } from './types'

type View = 'er' | 'list'

// 拖拽调整宽度 hook
function useResize(onResize: (delta: number) => void) {
  const [isResizing, setIsResizing] = useState(false)
  const startPos = useRef(0)
  const resizeCallback = useRef(onResize)
  resizeCallback.current = onResize

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    startPos.current = e.clientX
    setIsResizing(true)
  }, [])

  useEffect(() => {
    if (!isResizing) return
    let frame = 0
    let pendingDelta = 0
    const flush = () => {
      frame = 0
      if (pendingDelta) resizeCallback.current(pendingDelta)
      pendingDelta = 0
    }
    const handleMouseMove = (e: MouseEvent) => {
      const delta = e.clientX - startPos.current
      startPos.current = e.clientX
      pendingDelta += delta
      if (!frame) frame = requestAnimationFrame(flush)
    }
    const handleMouseUp = () => {
      cancelAnimationFrame(frame)
      flush()
      setIsResizing(false)
    }
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [isResizing])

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
  const [graphLoading, setGraphLoading] = useState(false)
  const [graphError, setGraphError] = useState('')
  const [graphRetry, setGraphRetry] = useState(0)
  const tableCache = useRef(new Map<string, TableDetail>())
  const loadVersion = useRef(0)

  const openModel = useCallback((detail: ModelDetail) => {
    tableCache.current.clear()
    setGraph(null)
    setGraphError('')
    setSelectedTableId(null)
    setTableDetail(null)
    setTableLoading(false)
    setView(detail.summary.tables >= LARGE_MODEL_TABLES || detail.summary.references >= LARGE_MODEL_EDGES ? 'list' : 'er')
    setModel(detail)
  }, [])

  useEffect(() => {
    if (!model || view !== 'er' || graph) {
      setGraphLoading(false)
      return
    }
    const controller = new AbortController()
    setGraphLoading(true)
    setGraphError('')
    getGraph(model.id, controller.signal).then(data => {
      if (!controller.signal.aborted) setGraph(data)
    }).catch(() => {
      if (!controller.signal.aborted) setGraphError('ER 图加载失败')
    }).finally(() => {
      if (!controller.signal.aborted) setGraphLoading(false)
    })
    return () => controller.abort()
  }, [model, view, graph, graphRetry])

  useEffect(() => {
    const controller = new AbortController()
    if (!model || !selectedTableId) {
      setTableDetail(null)
      setTableLoading(false)
      return
    }
    const cacheKey = `${model.id}:${selectedTableId}`
    const cached = tableCache.current.get(cacheKey)
    if (cached) {
      setTableDetail(cached)
      setTableLoading(false)
      return
    }
    setTableDetail(null)
    setTableLoading(true)
    getTable(selectedTableId, controller.signal).then(detail => {
      if (controller.signal.aborted) return
      if (tableCache.current.size >= 100) tableCache.current.delete(tableCache.current.keys().next().value!)
      tableCache.current.set(cacheKey, detail)
      setTableDetail(detail)
    }).catch(() => {
      if (!controller.signal.aborted) message.error('获取表详情失败')
    }).finally(() => {
      if (!controller.signal.aborted) setTableLoading(false)
    })
    return () => controller.abort()
  }, [model, selectedTableId, message])

  const leftResize = useResize((delta) => {
    setLeftWidth(w => Math.min(Math.max(w + delta, 220), 500))
  })
  const rightResize = useResize((delta) => {
    setRightWidth(w => Math.min(Math.max(w - delta, 280), 600))
  })

  const handleUpload = useCallback(async (file: File) => {
    const version = ++loadVersion.current
    setUploading(true)
    try {
      const res = await uploadPdm(file)
      const modelDetail = await getModel(res.model_id)
      if (version !== loadVersion.current) return
      openModel(modelDetail)
      message.success(`解析成功：${res.summary.tables} 张表、${res.summary.columns} 个字段、${res.summary.references} 条关系`)
    } catch (err: any) {
      if (version !== loadVersion.current) return
      const errMsg = err?.response?.data?.detail || err?.message || '上传失败'
      message.error(errMsg)
    } finally {
      if (version === loadVersion.current) setUploading(false)
    }
  }, [message, openModel])

  const handleLoadSample = useCallback(async () => {
    const version = ++loadVersion.current
    setUploading(true)
    try {
      const res = await loadSamplePdm()
      const modelDetail = await getModel(res.model_id)
      if (version !== loadVersion.current) return
      openModel(modelDetail)
      message.success(`示例模型加载成功：${res.summary.tables} 张表`)
    } catch (err: any) {
      if (version !== loadVersion.current) return
      const errMsg = err?.response?.data?.detail || err?.message || '加载示例模型失败'
      message.error(errMsg)
    } finally {
      if (version === loadVersion.current) setUploading(false)
    }
  }, [message, openModel])

  const handleSelectTable = useCallback((tableId: string) => {
    setSelectedTableId(tableId || null)
  }, [])

  const handleReset = useCallback(() => {
    loadVersion.current++
    tableCache.current.clear()
    setUploading(false)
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
                    key={model.id}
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
                  graph ? (
                    <React.Suspense fallback={<div className="graph-loading"><Spin /> 正在打开 ER 图</div>}>
                      <ERDiagram key={model.id} graph={graph} selectedTableId={selectedTableId} onNodeClick={handleSelectTable} />
                    </React.Suspense>
                  ) : (
                    <div className="graph-loading" role="status">
                      {graphLoading ? <><Spin /> 正在加载 ER 图，表列表和搜索已可使用</> : (
                        <>{graphError || '准备加载 ER 图'} <Button onClick={() => setGraphRetry(value => value + 1)}>重试</Button></>
                      )}
                    </div>
                  )
                ) : (
                  <TableListView
                    key={model.id}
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
