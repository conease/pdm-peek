import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ReactFlow, ReactFlowProvider, Background, BackgroundVariant, Controls, MiniMap,
  useNodesState, useEdgesState, Handle, Position, MarkerType, BaseEdge, getStraightPath, useReactFlow,
  type EdgeProps, type NodeProps, type NodeTypes, type EdgeTypes,
} from '@xyflow/react'
import { Button, Tooltip, Radio, Space, Spin, Tag } from 'antd'
import { ReloadOutlined, FullscreenOutlined, TableOutlined, ApiOutlined, FileTextOutlined } from '@ant-design/icons'
import '@xyflow/react/dist/style.css'
import type { ERGraph } from '../types'
import { buildGraph, highlightNodes, highlightEdges, neighborhood, type ERNode } from '../graph/display'
import {
  gridPositions, LARGE_MODEL_TABLES, LARGE_MODEL_EDGES,
  type LayoutMode, type LayoutPosition, type LayoutReply,
} from '../graph/layoutTypes'

interface ERDiagramProps {
  graph: ERGraph
  selectedTableId: string | null
  onNodeClick: (tableId: string) => void
}

// Weak keys release model data when it is no longer in use; tab switches reuse the same graph.
const layoutCache = new WeakMap<ERGraph, Map<LayoutMode, LayoutPosition[]>>()
const preferences = new WeakMap<ERGraph, { layout: LayoutMode; local: boolean }>()
const EMPTY_NEIGHBORS = new Set<string>()
const proOptions = { hideAttribution: true }
const defaultEdgeOptions = {
  markerEnd: { type: MarkerType.ArrowClosed, color: '#94a3b8', width: 14, height: 14 },
}

const ERTableNode = React.memo(function ERTableNode({ data, selected }: NodeProps<ERNode>) {
  return (
    <div className={`er-card${data.compact ? ' compact' : ''}${data.highlighted || selected ? ' highlighted' : ''}${data.dimmed ? ' dimmed' : ''}${data.external ? ' external' : ''}`}>
      <Handle type="target" position={Position.Top} id="top" style={{ opacity: 0 }} />
      <Handle type="source" position={Position.Bottom} id="bottom" style={{ opacity: 0 }} />
      <div className="er-card-header">
        <strong title={data.label}><TableOutlined /> {data.label}</strong>
        <span title={`${data.module || '根目录表'} · ${data.name}`}>{data.name || '—'}</span>
      </div>
      <div className="er-card-stats">
        <span>{data.columnCount} 字段</span>
        {!!data.notesCount && <span title={`${data.notesCount} 条 Notes，在右侧备注页查看`}><FileTextOutlined /> {data.notesCount}</span>}
        {data.external && <span className="er-external-label">跨模块</span>}
        {data.fkCount > 0 && <span><ApiOutlined /> {data.fkCount} 出边</span>}
      </div>
    </div>
  )
})

const RelaEdge = React.memo(function RelaEdge(props: EdgeProps) {
  const [path] = getStraightPath(props)
  return <BaseEdge path={path} markerEnd={props.markerEnd} style={props.style} />
})
const nodeTypes: NodeTypes = { er: ERTableNode }
const edgeTypes: EdgeTypes = { rela: RelaEdge }

function ERDiagramInner({ graph, selectedTableId, onNodeClick }: ERDiagramProps) {
  const large = graph.nodes.length >= LARGE_MODEL_TABLES || graph.edges.length >= LARGE_MODEL_EDGES
  const [layout, setLayout] = useState<LayoutMode>(() => preferences.get(graph)?.layout || (large ? 'GRID' : 'LR'))
  const [local, setLocal] = useState(() => preferences.get(graph)?.local || false)
  const localActive = local && Boolean(selectedTableId)
  const [showMiniMap, setShowMiniMap] = useState(!large)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [layoutRun, setLayoutRun] = useState(0)
  const [busy, setBusy] = useState(false)
  const [layoutError, setLayoutError] = useState('')
  const [ready, setReady] = useState(0)
  const hoverFrame = useRef(0)
  const focusedGraph = useMemo(() => local && selectedTableId ? neighborhood(graph, selectedTableId) : graph, [graph, local, selectedTableId])
  const base = useMemo(() => buildGraph(focusedGraph, large), [focusedGraph, large])
  const [nodes, setNodes, onNodesChange] = useNodesState<ERNode>(base.nodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(base.edges)
  const { fitView, setCenter, setViewport, getNode } = useReactFlow<ERNode>()
  const focus = selectedTableId || hoveredId

  useEffect(() => {
    preferences.set(graph, { layout, local })
  }, [graph, layout, local])

  useEffect(() => {
    let cancelled = false
    let worker: Worker | undefined
    let timeout: number | undefined
    setBusy(false)
    setLayoutError('')
    setHoveredId(null)
    setNodes(base.nodes)
    setEdges(base.edges)
    const inputNodes = base.nodes.map(n => ({ id: n.id, label: n.data.label }))
    const finish = (positions: LayoutPosition[]) => {
      if (cancelled) return
      window.clearTimeout(timeout)
      worker?.terminate()
      const byId = new Map(positions.map(p => [p.id, p]))
      setNodes(current => current.map(n => {
        const p = byId.get(n.id)
        return p ? { ...n, position: { x: p.x, y: p.y } } : n
      }))
      setBusy(false)
      setReady(value => value + 1)
    }
    const save = (positions: LayoutPosition[]) => {
      let cached = layoutCache.get(focusedGraph)
      if (!cached) {
        cached = new Map()
        layoutCache.set(focusedGraph, cached)
      }
      cached.set(layout, positions)
      finish(positions)
    }
    const fallback = () => {
      if (cancelled) return
      setLayoutError('此布局暂时不可用，已显示网格。可重试或切换布局。')
      finish(gridPositions(inputNodes))
    }
    const cached = layoutCache.get(focusedGraph)?.get(layout)
    if (cached) finish(cached)
    else if (layout === 'GRID' || base.nodes.length === 0) save(gridPositions(inputNodes))
    else {
      setBusy(true)
      try {
        worker = new Worker(new URL('../graph/layout.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = (event: MessageEvent<LayoutReply>) => {
          if (cancelled) return
          if ('positions' in event.data) save(event.data.positions)
          else fallback()
        }
        worker.onerror = fallback
        worker.onmessageerror = fallback
        worker.postMessage({ mode: layout, nodes: inputNodes, edges: base.edges.map(e => ({ source: e.source, target: e.target })) })
        timeout = window.setTimeout(fallback, 30000)
      } catch {
        fallback()
      }
    }
    // Termination also prevents a stale layout from overwriting a newer selection/model.
    return () => {
      cancelled = true
      window.clearTimeout(timeout)
      worker?.terminate()
    }
  }, [base, focusedGraph, layout, layoutRun, setNodes, setEdges])

  useEffect(() => {
    const neighbors = focus ? base.adjacency.get(focus) || EMPTY_NEIGHBORS : EMPTY_NEIGHBORS
    setNodes(current => highlightNodes(current, focus, neighbors))
    setEdges(current => highlightEdges(current, focus, neighbors, large))
  }, [focus, base, large, ready, setNodes, setEdges])

  useEffect(() => {
    if (!ready) return
    const frame = requestAnimationFrame(() => {
      // Fitting a huge graph makes every node visible and defeats viewport culling.
      if (large && !localActive) void setViewport({ x: 24, y: 24, zoom: 0.7 })
      else void fitView({ padding: 0.2, duration: large ? 0 : 220 })
    })
    return () => cancelAnimationFrame(frame)
  }, [ready, fitView, setViewport, large, localActive])

  // A selection from the virtual list can be outside the current viewport.
  useEffect(() => {
    if (!selectedTableId || busy) return
    const frame = requestAnimationFrame(() => {
      const node = getNode(selectedTableId)
      if (node) void setCenter(node.position.x + 110, node.position.y + 48, { zoom: 1, duration: large ? 0 : 220 })
    })
    return () => cancelAnimationFrame(frame)
  }, [selectedTableId, busy, ready, getNode, setCenter, large])

  useEffect(() => () => cancelAnimationFrame(hoverFrame.current), [])
  const handleHover = useCallback((_event: React.MouseEvent, node: ERNode) => {
    if (selectedTableId) return
    cancelAnimationFrame(hoverFrame.current)
    hoverFrame.current = requestAnimationFrame(() => setHoveredId(node.id))
  }, [selectedTableId])
  const clearHover = useCallback(() => {
    cancelAnimationFrame(hoverFrame.current)
    setHoveredId(null)
  }, [])
  const handleClick = useCallback((_event: React.MouseEvent, node: ERNode) => onNodeClick(node.id), [onNodeClick])
  const clearSelection = useCallback(() => onNodeClick(''), [onNodeClick])
  const miniMapColor = useCallback((n: ERNode) => n.id === selectedTableId ? '#2563eb' : '#4f46e5', [selectedTableId])

  return (
    <div className="er-diagram">
      <div className="er-toolbar">
        <Space wrap size={6}>
          <Radio.Group value={layout} onChange={e => setLayout(e.target.value)} size="small" optionType="button" buttonStyle="solid">
            <Radio.Button value="LR">分层 LR</Radio.Button>
            <Radio.Button value="TB">分层 TB</Radio.Button>
            <Radio.Button value="CIRCLE">环形</Radio.Button>
            <Radio.Button value="GRID">网格</Radio.Button>
          </Radio.Group>
          <Tooltip title="重新应用当前布局">
            <Button size="small" aria-label="重新应用当前布局" icon={<ReloadOutlined />} onClick={() => setLayoutRun(value => value + 1)} />
          </Tooltip>
          <Tooltip title="适应视图">
            <Button size="small" aria-label="适应视图" icon={<FullscreenOutlined />} onClick={() => { void fitView({ padding: 0.2, duration: large ? 0 : 220 }) }} />
          </Tooltip>
          <Radio.Group value={localActive} onChange={e => setLocal(e.target.value)} size="small" optionType="button">
            <Radio.Button value={false}>全图</Radio.Button>
            <Radio.Button value={true} disabled={!selectedTableId}>一层关联</Radio.Button>
          </Radio.Group>
          <Button size="small" onClick={() => setShowMiniMap(value => !value)}>{showMiniMap ? '隐藏小地图' : '显示小地图'}</Button>
          <Tag>{base.nodes.length} / {graph.nodes.length} 表 · {base.edges.length} 关联</Tag>
          {busy && <span role="status"><Spin size="small" /> 正在排列，可继续浏览或切换布局</span>}
          {layoutError && <span role="alert" style={{ color: '#b45309' }}>{layoutError}</span>}
        </Space>
      </div>
      <ReactFlow<ERNode>
        nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
        onNodeClick={handleClick} onNodeMouseEnter={handleHover} onNodeMouseLeave={clearHover}
        onPaneClick={clearSelection} defaultEdgeOptions={defaultEdgeOptions}
        onlyRenderVisibleElements={large} nodesConnectable={false} deleteKeyCode={null}
        proOptions={proOptions} minZoom={0.02} maxZoom={2} fitView={!large}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#e2e8f0" />
        {showMiniMap && <MiniMap<ERNode> pannable zoomable nodeColor={miniMapColor} style={{ width: 160, height: 100 }} />}
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  )
}

export const ERDiagram = React.memo(function ERDiagram(props: ERDiagramProps) {
  return <ReactFlowProvider><ERDiagramInner {...props} /></ReactFlowProvider>
})
