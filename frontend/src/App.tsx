import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { ConfigProvider, App as AntdApp, Button, Tooltip, Spin, Checkbox, Empty, Modal, Tag } from 'antd'
import { MenuFoldOutlined, MenuUnfoldOutlined, RightOutlined, LeftOutlined } from '@ant-design/icons'
import zhCN from 'antd/locale/zh_CN'
import { Header } from './components/Header'
import { UploadZone } from './components/UploadZone'
import { ModelTree } from './components/ModelTree'
const ERDiagram = React.lazy(() => import('./components/ERDiagram').then(module => ({ default: module.ERDiagram })))
import { Inspector } from './components/Inspector'
import { TableListView } from './components/TableListView'
import { ExportDialog } from './components/ExportDialog'
import { DiagramNotesDialog, DiagramNotesShelf } from './components/DiagramNotes'
import { DiagramNoteInspector } from './components/NotesReader'
import { diagramNoteCount } from './notes'
import { createExportOptions, type ExportOptions } from './exportOptions'
import { LARGE_MODEL_TABLES, LARGE_MODEL_EDGES } from './graph/layoutTypes'
import { EMPTY_MODULES, tablesInModule, graphInModule } from './modules'
import { exportErrorMessage, getTable, getGraph, type DdlDialect } from './api'
import type { EditorTarget } from './components/PdmEditor'
import { useTableEditing } from './hooks/useTableEditing'
import { usePdmDraft } from './hooks/usePdmDraft'
import { downloadDraft } from './pdmDraft'
import type { PdmEdit } from './pdmEditing'
import type { ModelDetail, TableDetail, ERGraph, DiagramNoteSummary } from './types'

const PdmEditor = React.lazy(() => import('./components/PdmEditor').then(module => ({ default: module.PdmEditor })))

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
  const draft = usePdmDraft()
  const [editor, setEditor] = useState<EditorTarget | null>(null)
  const [replacement, setReplacement] = useState<{ file?: File } | null>(null)
  const uploadInput = useRef<HTMLInputElement>(null)
  const pendingBackup = draft.active ?? draft.saved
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
  const [moduleId, setModuleId] = useState<string | null>(null)
  const [showExternal, setShowExternal] = useState(false)
  const [exportOptions, setExportOptions] = useState<ExportOptions | null>(null)
  const [notesDialogOpen, setNotesDialogOpen] = useState(false)
  const [showNotes, setShowNotes] = useState(false)
  const [noteDiagramId, setNoteDiagramId] = useState<string | null>(null)
  const [selectedNote, setSelectedNote] = useState<DiagramNoteSummary | null>(null)
  const openExport = (options: Partial<ExportOptions>) => setExportOptions(createExportOptions({
    module_id: moduleId ?? '', dialect, ...options,
  }))
  const modules = model?.modules || EMPTY_MODULES
  const scopedTables = useMemo(() => model ? tablesInModule(model.tables, modules, moduleId) : [], [model, modules, moduleId])
  const scopedGraph = useMemo(() => graph ? graphInModule(graph, modules, moduleId, showExternal) : null, [graph, modules, moduleId, showExternal])
  const scopeLabel = moduleId === null ? '全部模块' : moduleId === '' ? '根目录表' : modules.find(m => m.id === moduleId)?.path || '未知模块'
  const rootTableCount = useMemo(() => model?.tables.filter(t => !t.module_id).length || 0, [model])
  const handleModuleSelect = useCallback((id: string | null) => {
    setModuleId(id)
    setSelectedTableId(null)
    setSelectedNote(null)
    setNoteDiagramId(null)
    setNotesDialogOpen(false)
  }, [])
  const tableCache = useRef(new Map<string, TableDetail>())

  const openModel = useCallback((detail: ModelDetail) => {
    setExportOptions(null)
    setEditor(null)
    tableCache.current.clear()
    setModuleId(null)
    setShowExternal(false)
    setGraph(null)
    setGraphError('')
    setSelectedTableId(null)
    setTableDetail(null)
    setTableLoading(false)
    setSelectedNote(null)
    setNotesDialogOpen(false)
    setNoteDiagramId(null)
    setShowNotes(!!detail.diagram_note_count && detail.summary.tables < LARGE_MODEL_TABLES && detail.summary.references < LARGE_MODEL_EDGES)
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
    getTable(model.id, selectedTableId, controller.signal).then(detail => {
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

  const replaceFile = async (file?: File) => {
    setReplacement(null)
    try {
      const detail = await draft.replace(file)
      openModel(detail)
      message.success(`已打开模型，包含 ${detail.summary.tables} 张表`)
    } catch (error) {
      message.error(await exportErrorMessage(error))
    }
  }

  const requestReplacement = (file?: File) => {
    if (pendingBackup) guard(() => setReplacement({ file }))
    else void replaceFile(file)
  }

  const resumeDraft = async () => {
    try {
      const detail = await draft.resume()
      if (detail) openModel(detail)
      else {
        handleReset()
        message.info('没有可恢复的草稿')
      }
    } catch (error) {
      message.error(await exportErrorMessage(error))
    }
  }

  const applyEdit = async (change: PdmEdit, editId: string, confirmation?: string) => {
    const result = await draft.apply(change, editId, confirmation)
    if ('impacts' in result) return result
    const { detail } = result
    tableCache.current.clear()
    setGraph(null)
    setGraphError('')
    setTableDetail(null)
    setExportOptions(null)
    setNotesDialogOpen(false)
    setSelectedNote(null)
    setModel(detail)
    if (change.kind === 'save_table' && !change.table_id) {
      const created = detail.tables.find(table => !model?.tables.some(old => old.id === table.id))
      if (created) {
        setModuleId(created.module_id ?? '')
        setSelectedTableId(created.id)
        setRightOpen(true)
      }
    } else if (selectedTableId && !detail.tables.some(table => table.id === selectedTableId)) {
      setSelectedTableId(null)
    }
    setEditor(null)
    return null
  }

  const activeTable = tableDetail?.id === selectedTableId ? tableDetail : null
  const editing = useTableEditing(activeTable, draft.busy, applyEdit)
  const editLocked = draft.busy || !!editing.pending
  const guard = editing.guard

  const handleSelectTable = (tableId: string) => {
    if (tableId && tableId === selectedTableId) {
      setRightOpen(true)
      return
    }
    guard(() => {
      setSelectedTableId(tableId || null)
      setSelectedNote(null)
      if (tableId) setRightOpen(true)
    })
  }

  const handleSelectNote = (note: DiagramNoteSummary) => guard(() => {
    setSelectedNote(note)
    setSelectedTableId(null)
    setRightOpen(true)
  })

  const locateNoteTable = useCallback((tableId: string) => {
    // Explicit links can point outside the current module; change scope before focusing.
    if (!scopedTables.some(t => t.id === tableId)) setModuleId(null)
    setSelectedTableId(tableId)
    setSelectedNote(null)
    setRightOpen(true)
  }, [scopedTables])

  const handleReset = useCallback(() => {
    setExportOptions(null)
    setEditor(null)
    tableCache.current.clear()
    setModel(null)
    setGraph(null)
    setSelectedTableId(null)
    setTableDetail(null)
    setSelectedNote(null)
    setNotesDialogOpen(false)
    setShowNotes(false)
    setNoteDiagramId(null)
  }, [])

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Header
        model={model}
        onUploadClick={() => uploadInput.current?.click()}
        onGoHome={editLocked || editor ? undefined : () => guard(handleReset)}
        uploadDisabled={!draft.ready || draft.busy || !!editor}
        onDownloadPdm={draft.active ? () => downloadDraft(draft.active!) : undefined}
        dialect={dialect}
        onDialectChange={setDialect}
        onExport={() => openExport({ scope: 'all' })}
      />
      <input ref={uploadInput} type="file" accept=".pdm" hidden onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) requestReplacement(file)
      }} />
      <Modal title="替换最近草稿" open={!!replacement} onCancel={() => setReplacement(null)}
        onOk={() => replacement && replaceFile(replacement.file)} okText="上传并替换" cancelText="取消">
        <p>新文件解析并保存成功后，将替换 {pendingBackup?.filename}。</p>
        {pendingBackup && <Button onClick={() => downloadDraft(pendingBackup)}>先下载当前 PDM</Button>}
      </Modal>
      {model && editor && <React.Suspense fallback={<Modal open title="正在加载编辑器" footer={null}
        onCancel={() => setEditor(null)}><Spin /></Modal>}>
        <PdmEditor model={model} moduleId={moduleId} target={editor}
          value={editing.value} dirty={editing.dirty} disabled={editLocked}
          onChange={editing.setValue} onUndo={editing.undo} onClose={() => setEditor(null)} onApply={editing.submit} />
      </React.Suspense>}
      <Modal title="当前表有待应用的修改" open={!!editing.leave} onCancel={editing.stay}
        footer={<div className="pdm-field-actions">
          <Button onClick={editing.stay}>留在当前表</Button>
          <Button danger onClick={editing.discard}>放弃修改</Button>
          <Button type="primary" disabled={draft.status === 'conflict'} onClick={editing.applyAndLeave}>应用并继续</Button>
        </div>}>
        <p>离开前是否应用对 {activeTable?.code} 的修改？</p>
      </Modal>
      <Modal title="确认连带影响" zIndex={1100} open={!!editing.pending} onCancel={editing.cancelPreview}
        onOk={editing.confirm} okText="确认并应用" cancelText="取消" confirmLoading={draft.busy}
        closable={!draft.busy} maskClosable={false} keyboard={!draft.busy} cancelButtonProps={{ disabled: draft.busy }}>
        <ul className="pdm-impact-list">{editing.pending?.impacts.map(impact => <li key={impact}>{impact}</li>)}</ul>
      </Modal>
      {model && exportOptions && <ExportDialog model={model} initial={exportOptions} onClose={() => setExportOptions(null)} />}

          {!model ? (
            <UploadZone onUpload={requestReplacement} onLoadSample={() => requestReplacement()} loading={draft.busy || !draft.ready}
              saved={draft.saved} onResume={resumeDraft} conflict={draft.status === 'conflict'} />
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
                    tables={scopedTables}
                    modules={modules}
                    moduleId={moduleId}
                    onModuleSelect={id => guard(() => handleModuleSelect(id))}
                    totalTables={model.tables.length}
                    rootTableCount={rootTableCount}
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

                <div className="module-scope-bar">
                  <span title={scopeLabel}>范围：{scopeLabel}</span>
                  <span>{scopedTables.length} / {model.tables.length} 表{moduleId ? '（含子模块）' : ''}</span>
                  {view === 'er' && moduleId !== null && <Checkbox checked={showExternal} onChange={e => {
                    const checked = e.target.checked
                    if (!checked && selectedTableId && !scopedTables.some(t => t.id === selectedTableId)) {
                      guard(() => { setShowExternal(false); setSelectedTableId(null) })
                    } else setShowExternal(checked)
                  }}>显示跨模块关联</Checkbox>}
                  {view === 'er' && diagramNoteCount(model, moduleId) > 0 && <Checkbox checked={showNotes} onChange={e => setShowNotes(e.target.checked)}>显示便签</Checkbox>}
                  <Button size="small" disabled={draft.busy || draft.status === 'conflict'}
                    onClick={() => guard(() => setEditor({ mode: 'table' }))}>新建表</Button>
                  {selectedTableId && model.tables.some(table => table.id === selectedTableId) && <>
                    <Button size="small" disabled={draft.busy || draft.status === 'conflict'} onClick={() => guard(() => setEditor({
                      mode: 'references', table: model.tables.find(table => table.id === selectedTableId),
                    }))}>编辑外键</Button>
                  </>}
                  <Tag color={draft.status === 'saved' ? 'green' : 'orange'} role="status" style={{ margin: 0 }}>
                    {draft.status === 'saved' ? '草稿已保存' : draft.status === 'unsaved' ? '未保存 · 可下载当前版本' : '草稿已在其他标签页更新'}
                  </Tag>
                  {draft.status === 'conflict' && <Button size="small" disabled={draft.busy} onClick={() => guard(resumeDraft)}>重新载入最近草稿</Button>}
                  <Button size="small" onClick={() => setNotesDialogOpen(true)}>便签列表（{diagramNoteCount(model, moduleId)}）</Button>
                  <Button size="small" onClick={() => openExport({ scope: moduleId === null ? 'all' : 'module' })}>
                    {moduleId === null ? '导出此范围' : '导出当前模块'}
                  </Button>
                </div>
                <div className="model-view-content">
                {view === 'er' ? (
                  scopedGraph ? (
                    scopedGraph.nodes.length === 0 ? <div className="graph-loading"><Empty description="当前模块没有表" image={Empty.PRESENTED_IMAGE_SIMPLE} /></div> : (
                      <React.Suspense fallback={<div className="graph-loading"><Spin /> 正在打开 ER 图</div>}>
                        <ERDiagram key={JSON.stringify([model.id, moduleId, showExternal])} graph={scopedGraph} selectedTableId={selectedTableId} onNodeClick={handleSelectTable} />
                      </React.Suspense>
                    )
                  ) : (
                    <div className="graph-loading" role="status">
                      {graphLoading ? <><Spin /> 正在加载 ER 图，表列表和搜索已可使用</> : (
                        <>{graphError || '准备加载 ER 图'} <Button onClick={() => setGraphRetry(value => value + 1)}>重试</Button></>
                      )}
                    </div>
                  )
                ) : (
                  <TableListView
                    key={JSON.stringify([model.id, moduleId])}
                    tables={scopedTables}
                    selectedId={selectedTableId}
                    onSelect={handleSelectTable}
                  />
                )}
                </div>
                {view === 'er' && showNotes && diagramNoteCount(model, moduleId) > 0 && <div className="diagram-notes-shelf">
                  <DiagramNotesShelf model={model} moduleId={moduleId} diagramId={noteDiagramId} onDiagramChange={setNoteDiagramId} onSelect={handleSelectNote} />
                </div>}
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
                    aria-label={rightOpen ? '收起右侧栏' : '展开右侧栏'}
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

                {rightOpen && (selectedNote ? <DiagramNoteInspector key={selectedNote.id} model={model} note={selectedNote} width={rightWidth}
                  onBack={() => { setSelectedNote(null); setNotesDialogOpen(true) }} onLocate={locateNoteTable} /> : (
                  <Inspector
                    key={JSON.stringify([model.created_at, tableDetail?.id])}
                    table={activeTable}
                    draft={editing.value}
                    dirty={editing.dirty}
                    disabled={editLocked || draft.status === 'conflict'}
                    onMaintain={() => setEditor({ mode: 'table', table: model.tables.find(t => t.id === selectedTableId) })}
                    onChange={editing.setValue}
                    onUndo={editing.undo}
                    onApply={() => editing.value && editing.submit(editing.value)}
                    loading={tableLoading}
                    width={rightWidth}
                    modelId={model?.id ?? null}
                    model={model}
                    dialect={dialect}
                    onDialectChange={setDialect}
                    onExport={tableId => openExport({ scope: 'tables', table_ids: [tableId] })}
                  />
                ))}
              </div>
              <DiagramNotesDialog key={JSON.stringify([model.created_at, moduleId])} open={notesDialogOpen} onClose={() => setNotesDialogOpen(false)}
                model={model} moduleId={moduleId} diagramId={noteDiagramId} onDiagramChange={setNoteDiagramId} onSelect={handleSelectNote} />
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
