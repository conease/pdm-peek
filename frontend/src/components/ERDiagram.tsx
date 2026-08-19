import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as FlowNS from '@xyflow/react'
import dagre from 'dagre'
import { Button, Tooltip, Radio, Space, Spin, Tag, Empty } from 'antd'
import {
  ReloadOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
  VerticalAlignTopOutlined,
  ColumnWidthOutlined,
  BorderOutlined,
  TableOutlined,
  ApiOutlined,
  FullscreenOutlined,
} from '@ant-design/icons'
import '@xyflow/react/dist/style.css'
import type { ERGraph, GraphNode, GraphEdge } from '../types'

// @xyflow/react 的命名导出 + 默认导出经由 ESM re-export 时
// 部分 TS 版本解析会误把组件识别为命名空间，这里做一次统一解包。
const {
  ReactFlow: _ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  addEdge,
  Handle,
  Position,
  MarkerType,
  BaseEdge,
  getStraightPath,
  useReactFlow,
} = FlowNS as unknown as {
  ReactFlow: React.ComponentType<any>
  ReactFlowProvider: React.ComponentType<any>
  Background: React.ComponentType<any>
  BackgroundVariant: { Dots: any; Lines: any; Cross: any }
  Controls: React.ComponentType<any>
  MiniMap: React.ComponentType<any>
  useNodesState: any
  useEdgesState: any
  addEdge: any
  Handle: React.ComponentType<any>
  Position: any
  MarkerType: any
  BaseEdge: React.ComponentType<any>
  getStraightPath: (params: any) => [string, number, number, number, number]
  useReactFlow: () => {
    zoomIn: (opts?: any) => void
    zoomOut: (opts?: any) => void
    fitView: (opts?: any) => void
    fitBounds?: any
    setViewport?: any
    getViewport?: any
    setCenter?: any
    getZoom?: any
    setZoom?: any
  } & { fitView: (opts?: any) => void; getInternalNode?: any; getNodes: () => any[]; getEdges: () => any[]; toObject: () => any; project: (p: any) => any; setEdges: any; setNodes: any }
  ReactFlowInstance?: any
}
const ReactFlow = _ReactFlow
import type { Connection, Edge, Node, NodeTypes, EdgeTypes } from '@xyflow/react'
type ReactFlowInstance = any
type ReactFlowMouseEvent = any

export type LayoutMode = 'LR' | 'TB' | 'CIRCLE' | 'GRID'

interface ERDiagramProps {
  graph: ERGraph | null
  selectedTableId: string | null
  onNodeClick: (tableId: string) => void
}

interface NodeData extends Record<string, unknown> {
  label: string
  name?: string
  columnCount: number
  module?: string
  fkCount: number
  highlighted?: boolean
  dimmed?: boolean
}

/** 自定义 ER 节点：表头 + 统计 + 主键/外键视觉提示 */
function ERTableNode({
  data,
  selected,
}: {
  data: NodeData
  selected: boolean
}) {
  const opacity = data.dimmed ? 0.32 : 1
  const border = selected
    ? '2px solid #2563eb'
    : data.highlighted
    ? '2px solid #2563eb'
    : '1px solid #d9dde5'
  const shadow =
    selected || data.highlighted
      ? '0 8px 24px rgba(37, 99, 235, 0.16)'
      : '0 2px 6px rgba(0, 0, 0, 0.05)'
  const headerBg =
    data.highlighted || selected
      ? 'linear-gradient(90deg,#2563eb,#60a5fa)'
      : 'linear-gradient(90deg,#4f46e5,#6366f1)'

  return (
    <div
      style={{
        opacity,
        width: 220,
        background: '#fff',
        borderRadius: 10,
        overflow: 'hidden',
        border,
        boxShadow: shadow,
        fontSize: 12,
        transition: 'opacity 160ms ease, border-color 160ms ease, box-shadow 160ms ease',
      }}
    >
      <Handle type="target" position={Position.Top} style={{ opacity: 0 }} />
      <Handle type="source" position={Position.Bottom} style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Left} style={{ opacity: 0 }} />
      <Handle type="source" position={Position.Right} style={{ opacity: 0 }} />
      {/* header */}
      <div
        style={{
          padding: '8px 12px',
          background: headerBg,
          color: '#fff',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 12.5 }}>
            <TableOutlined style={{ marginRight: 4 }} />
            {data.label}
          </div>
          {data.name && (
            <div
              style={{
                fontSize: 10.5,
                opacity: 0.9,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                marginTop: 2,
              }}
            >
              {data.name}
            </div>
          )}
        </div>
        {data.module && (
          <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 10, padding: '0 5px', flexShrink: 0 }}>
            {data.module}
          </Tag>
        )}
      </div>
      {/* 统计行 */}
      <div
        style={{
          padding: '8px 12px',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <Tag color="geekblue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
          {data.columnCount} 字段
        </Tag>
        {data.fkCount > 0 && (
          <Tag color="purple" style={{ marginInlineEnd: 0, fontSize: 11 }}>
            <ApiOutlined style={{ fontSize: 10, marginRight: 2 }} />
            {data.fkCount} 出边
          </Tag>
        )}
      </div>
    </div>
  )
}

/** 自定义 ER 直线边：hover 时加粗变色 */
function RelaEdge(props: any) {
  const sourceX = props.sourceX as number
  const sourceY = props.sourceY as number
  const targetX = props.targetX as number
  const targetY = props.targetY as number
  const selected = Boolean(props.selected)
  const markerEnd = props.markerEnd
  const style = props.style || {}
  const [path] = getStraightPath({ sourceX, sourceY, targetX, targetY })
  return (
    <BaseEdge
      path={path}
      markerEnd={markerEnd}
      style={{
        ...style,
        stroke: selected ? '#2563eb' : (style as any)?.stroke,
        strokeWidth: selected ? 2.5 : (style as any)?.strokeWidth || 1.5,
      }}
    />
  )
}

const nodeTypes: NodeTypes = { er: ERTableNode }
const edgeTypes: EdgeTypes = { rela: RelaEdge }

/** dagre 布局 */
function runDagre(nodes: Node<NodeData>[], edges: Edge[], mode: LayoutMode): { nodes: Node<NodeData>[] } {
  const g = new dagre.graphlib.Graph()
  const rankdir = mode === 'TB' ? 'TB' : 'LR'
  g.setGraph({
    rankdir,
    nodesep: mode === 'TB' ? 40 : 70,
    ranksep: mode === 'TB' ? 80 : 110,
    marginx: 24,
    marginy: 24,
    acyclicer: 'greedy',
    ranker: 'longest-path',
  })
  g.setDefaultEdgeLabel(() => ({}))

  nodes.forEach(n => {
    const w = (n.measured as any)?.width || 220
    const h = (n.measured as any)?.height || 96
    g.setNode(n.id, { width: w, height: h })
  })
  edges.forEach(e => {
    if (g.hasNode(e.source) && g.hasNode(e.target)) g.setEdge(e.source, e.target)
  })

  try {
    dagre.layout(g)
  } catch (e) {
    console.warn('[ER] dagre 布局失败：', e)
    return { nodes }
  }

  const positioned = nodes.map(n => {
    const d = g.node(n.id)
    return {
      ...n,
      position: {
        x: d ? d.x - (((n.measured as any)?.width as number) || 220) / 2 : n.position.x,
        y: d ? d.y - (((n.measured as any)?.height as number) || 96) / 2 : n.position.y,
      },
    }
  })
  return { nodes: positioned }
}

/** 环形布局 */
function runCircle(nodes: Node<NodeData>[], edges: Edge[]): { nodes: Node<NodeData>[] } {
  const ids = new Set(nodes.map(n => n.id))
  const degree = new Map<string, number>()
  ids.forEach(id => degree.set(id, 0))
  edges.forEach(e => {
    if (ids.has(e.source)) degree.set(e.source, (degree.get(e.source) || 0) + 1)
    if (ids.has(e.target)) degree.set(e.target, (degree.get(e.target) || 0) + 1)
  })
  const sorted = [...nodes].sort((a, b) => (degree.get(a.id) || 0) - (degree.get(b.id) || 0))
  const n = sorted.length
  const r = Math.max(320, 90 * Math.sqrt(n))
  const cx = 0,
    cy = 0
  const positioned: Node<NodeData>[] = []
  sorted.forEach((node, i) => {
    const theta = (i / n) * Math.PI * 2 - Math.PI / 2
    const w = (node.measured as any)?.width || 220
    const h = (node.measured as any)?.height || 96
    positioned.push({
      ...node,
      position: {
        x: cx + r * Math.cos(theta) - w / 2,
        y: cy + r * Math.sin(theta) - h / 2,
      },
    })
  })
  return { nodes: positioned }
}

/** 网格布局 */
function runGrid(nodes: Node<NodeData>[]): { nodes: Node<NodeData>[] } {
  const cols = Math.max(1, Math.ceil(Math.sqrt(nodes.length)))
  const cellW = 260,
    cellH = 160
  const sorted = [...nodes].sort((a, b) =>
    (a.data.label as string).localeCompare(b.data.label as string, 'zh-CN'),
  )
  const positioned = sorted.map((node, i) => {
    const row = Math.floor(i / cols)
    const col = i % cols
    const w = (node.measured as any)?.width || 220
    const h = (node.measured as any)?.height || 96
    return {
      ...node,
      position: {
        x: col * cellW + (cellW - w) / 2,
        y: row * cellH + (cellH - h) / 2,
      },
    }
  })
  return { nodes: positioned }
}

const DEFAULT_SIZE = { width: 220, height: 96 }

const ERDiagramInner: React.FC<ERDiagramProps> = ({
  graph,
  selectedTableId,
  onNodeClick,
}) => {
  const initialNodes: Node<NodeData>[] = []
  const initialEdges: Edge[] = []
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges)
  const [layout, setLayout] = useState<LayoutMode>('LR')
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [measuring, setMeasuring] = useState(false)
  const [nodeMeasurements, setNodeMeasurements] = useState<Record<string, { width: number; height: number }>>({})

  // ---- graph nodes/edges 转换 ----
  const base = useMemo<{ nodes: Node<NodeData>[]; edges: Edge[] }>(() => {
    if (!graph) return { nodes: [], edges: [] }

    // 每个表作为外键源的出边计数（source 表有几条关联，等价于它有几个外键字段组）
    const fkOutCount = new Map<string, number>()
    const seenPair = new Set<string>()
    graph.edges.forEach((e: GraphEdge) => {
      const key = `${e.source}->${e.target}`
      if (seenPair.has(key)) return
      seenPair.add(key)
      fkOutCount.set(e.source, (fkOutCount.get(e.source) || 0) + 1)
    })

    const nodesArr: Node<NodeData>[] = graph.nodes.map((n: GraphNode, idx: number) => ({
      id: n.id,
      type: 'er',
      position: { x: (idx % 5) * 260, y: Math.floor(idx / 5) * 160 },
      data: {
        label: n.code,
        name: n.name,
        module: n.module || undefined,
        columnCount: n.column_count,
        fkCount: fkOutCount.get(n.id) || 0,
      },
      measured: { ...DEFAULT_SIZE },
    } as Node<NodeData>))

    // 同方向的 (source, target) 合并为一条边，累计 count/label
    const edgeMap = new Map<string, Edge>()
    graph.edges.forEach((e: GraphEdge) => {
      const key = `${e.source}|${e.target}`
      const existing = edgeMap.get(key)
      const pair = `${e.source_column}→${e.target_column}`
      if (existing) {
        const prev = existing.data as { count: number; label: string }
        existing.data = {
          count: prev.count + 1,
          label: [prev.label, pair].filter(Boolean).join('; '),
        }
      } else {
        edgeMap.set(key, {
          id: `e-${e.id ?? edgeMap.size}`,
          source: e.source,
          target: e.target,
          type: 'rela',
          animated: false,
          selected: false,
          data: { count: 1, label: pair },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#94a3b8', width: 14, height: 14 },
          style: { stroke: '#94a3b8', strokeWidth: 1.5 },
        })
      }
    })

    return { nodes: nodesArr, edges: Array.from(edgeMap.values()) }
  }, [graph])

  // ---- layout ----
  const applyLayout = useCallback(
    (mode: LayoutMode) => {
      setNodes((currNodes: Node<NodeData>[]) => {
        const enriched: Node<NodeData>[] = currNodes.map((n: Node<NodeData>) => {
          const m = nodeMeasurements[n.id]
          if (m) return { ...n, measured: { width: m.width, height: m.height } as any }
          return n
        })
        let result: { nodes: Node<NodeData>[] }
        if (mode === 'CIRCLE') result = runCircle(enriched, edges)
        else if (mode === 'GRID') result = runGrid(enriched)
        else result = runDagre(enriched, edges, mode)

        requestAnimationFrame(() => {
          if (rfInstance) rfInstance.fitView({ padding: 0.25, duration: 520 })
        })
        return result.nodes
      })
    },
    [edges, nodeMeasurements, rfInstance, setNodes],
  )

  // measure node sizes after mount
  useEffect(() => {
    if (!containerRef.current || nodes.length === 0) return
    setMeasuring(true)
    const to = window.setTimeout(() => {
      const els = containerRef.current!.querySelectorAll<HTMLDivElement>('.react-flow__node-er')
      const map: Record<string, { width: number; height: number }> = {}
      els.forEach(el => {
        const id = el.getAttribute('data-id')
        if (!id) return
        map[id] = { width: el.offsetWidth || DEFAULT_SIZE.width, height: el.offsetHeight || DEFAULT_SIZE.height }
      })
      setNodeMeasurements(map as any)
      setMeasuring(false)
    }, 360)
    return () => window.clearTimeout(to)
  }, [nodes.length, graph])

  // measurements ready OR layout changed -> apply layout
  useEffect(() => {
    if (nodes.length === 0) return
    if (Object.keys(nodeMeasurements).length === 0) return
    applyLayout(layout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, Object.keys(nodeMeasurements).length, nodes.length])

  // base changed -> reset
  useEffect(() => {
    setNodes(base.nodes)
    setEdges(base.edges)
    setNodeMeasurements({})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base.nodes.length, base.edges.length])

  // ---- hover/select highlight ----
  const activeFocusId = selectedTableId || hoveredId

  const adjacency = useMemo(() => {
    const m = new Map<string, Set<string>>()
    base.edges.forEach(e => {
      if (!m.has(e.source)) m.set(e.source, new Set())
      if (!m.has(e.target)) m.set(e.target, new Set())
      m.get(e.source)!.add(e.target)
      m.get(e.target)!.add(e.source)
    })
    return m
  }, [base.edges])

  const visibleNodes = useMemo(() => {
    if (!activeFocusId) {
      return nodes.map((n: Node<NodeData>) => ({
        ...n,
        data: { ...n.data, highlighted: n.id === selectedTableId, dimmed: false },
      }))
    }
    const neighbors = adjacency.get(activeFocusId) || new Set<string>()
    return nodes.map((n: Node<NodeData>) => {
      const isFocus = n.id === activeFocusId
      const isNeighbor = neighbors.has(n.id)
      return {
        ...n,
        data: {
          ...n.data,
          highlighted: isFocus || n.id === selectedTableId,
          dimmed: !(isFocus || isNeighbor),
        },
      }
    })
  }, [nodes, activeFocusId, adjacency, selectedTableId])

  const visibleEdges = useMemo(() => {
    if (!activeFocusId) {
      return edges.map((e: Edge) => ({
        ...e,
        selected: false,
        style: { stroke: '#94a3b8', strokeWidth: 1.5, opacity: 1 },
      }))
    }
    const neighbors = adjacency.get(activeFocusId) || new Set<string>()
    return edges.map((e: Edge) => {
      const onFocusPath = e.source === activeFocusId || e.target === activeFocusId
      const onNeighborPath = neighbors.has(e.source) && neighbors.has(e.target)
      const keep = onFocusPath || onNeighborPath
      return {
        ...e,
        selected: onFocusPath,
        animated: onFocusPath,
        style: {
          stroke: onFocusPath ? '#2563eb' : keep ? '#60a5fa' : '#d9dde5',
          strokeWidth: onFocusPath ? 2.8 : keep ? 1.8 : 1,
          opacity: keep ? 1 : 0.25,
        },
      }
    })
  }, [edges, activeFocusId, adjacency])

  const onConnect = useCallback(
    (c: Connection) => setEdges((prev: Edge[]) => addEdge({ ...c, type: 'rela' }, prev)),
    [setEdges],
  )

  const { zoomIn, zoomOut, fitView } = useReactFlow()

  if (!graph) {
    return (
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#fafbfc',
        }}
      >
        <Empty description="ER 图数据暂不可用" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      </div>
    )
  }

  return (
    <div ref={containerRef} style={{ flex: 1, position: 'relative', minWidth: 0 }}>
      <div
        style={{
          position: 'absolute',
          top: 12,
          left: 12,
          right: 12,
          zIndex: 10,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 12,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            background: '#fff',
            padding: '6px 8px',
            borderRadius: 10,
            boxShadow: '0 4px 14px rgba(15, 23, 42, 0.08)',
            border: '1px solid #eceef2',
            pointerEvents: 'auto',
          }}
        >
          <Space size={4} wrap>
            <Radio.Group
              value={layout}
              onChange={e => setLayout(e.target.value as LayoutMode)}
              size="small"
              optionType="button"
              buttonStyle="solid"
            >
              <Radio.Button value="LR">
                <ColumnWidthOutlined /> 分层 LR
              </Radio.Button>
              <Radio.Button value="TB">
                <VerticalAlignTopOutlined /> 分层 TB
              </Radio.Button>
              <Radio.Button value="CIRCLE">
                <BorderOutlined /> 环形
              </Radio.Button>
              <Radio.Button value="GRID">
                <TableOutlined /> 网格
              </Radio.Button>
            </Radio.Group>
            <Tooltip title="重新应用当前布局">
              <Button size="small" icon={<ReloadOutlined />} onClick={() => applyLayout(layout)} />
            </Tooltip>
            <Tooltip title="适应视图">
              <Button
                size="small"
                icon={<FullscreenOutlined />}
                onClick={() => fitView({ padding: 0.2, duration: 420 })}
              />
            </Tooltip>
            {measuring && <Spin size="small" />}
          </Space>
        </div>
        <div
          style={{
            background: '#fff',
            padding: '6px 8px',
            borderRadius: 10,
            boxShadow: '0 4px 14px rgba(15, 23, 42, 0.08)',
            border: '1px solid #eceef2',
            pointerEvents: 'auto',
          }}
        >
          <Space size={2} wrap>
            <Tooltip title="放大">
              <Button size="small" icon={<ZoomInOutlined />} onClick={() => zoomIn({ duration: 220 })} />
            </Tooltip>
            <Tooltip title="缩小">
              <Button size="small" icon={<ZoomOutOutlined />} onClick={() => zoomOut({ duration: 220 })} />
            </Tooltip>
            <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
              {base.nodes.length} 表 / {base.edges.length} 关联
            </Tag>
            {selectedTableId && (
              <Tag color="gold" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                选中：{base.nodes.find((n: Node<NodeData>) => n.id === selectedTableId)?.data.label || selectedTableId.slice(0, 8)}
              </Tag>
            )}
          </Space>
        </div>
      </div>

      <ReactFlow
        nodes={visibleNodes}
        edges={visibleEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onInit={setRfInstance}
        onNodeClick={(_ev: unknown, node: Node<NodeData>) => onNodeClick(node.id)}
        onNodeMouseEnter={(_ev: unknown, node: Node<NodeData>) => setHoveredId(node.id)}
        onNodeMouseLeave={() => setHoveredId(null)}
        onPaneClick={() => onNodeClick('')}
        fitView
        nodesDraggable
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
        selectionOnDrag
        minZoom={0.08}
        maxZoom={2}
        panOnDrag
        attributionPosition="bottom-left"
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#e2e8f0" />
        <MiniMap
          pannable
          zoomable
          nodeStrokeWidth={2}
          nodeColor={(n: Node) =>
            n.id === selectedTableId ? '#2563eb' : n.type === 'er' ? '#4f46e5' : '#9ca3af'
          }
          style={{
            right: 12,
            bottom: 12,
            borderRadius: 10,
            overflow: 'hidden',
            boxShadow: '0 4px 14px rgba(15,23,42,0.08)',
            border: '1px solid #eceef2',
            width: 200,
            height: 140,
          }}
        />
        <Controls
          showInteractive={false}
          style={{
            left: 12,
            bottom: 12,
            borderRadius: 10,
            overflow: 'hidden',
            boxShadow: '0 4px 14px rgba(15,23,42,0.08)',
            border: '1px solid #eceef2',
          }}
        />
      </ReactFlow>
    </div>
  )
}

export const ERDiagram: React.FC<ERDiagramProps> = (props) => (
  <ReactFlowProvider>
    <ERDiagramInner {...props} />
  </ReactFlowProvider>
)
