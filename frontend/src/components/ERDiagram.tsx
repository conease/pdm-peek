import React, { useMemo, useEffect } from 'react'
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Handle,
  Position,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
  type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Empty, Spin } from 'antd'
import type { ERGraph, GraphNode, GraphEdge } from '../types'

interface ERDiagramProps {
  graph: ERGraph | null
  selectedTableId: string | null
  onNodeClick: (tableId: string) => void
  loading?: boolean
}

// 自定义表节点
type TableNodeData = {
  code: string
  name: string
  columnCount: number
  isSelected: boolean
}

const TableNode: React.FC<NodeProps<Node<TableNodeData>>> = ({ data }) => {
  return (
    <div className="react-flow__node-tableNode" style={{
      borderColor: data.isSelected ? 'var(--color-brand)' : undefined,
      boxShadow: data.isSelected ? '0 0 0 2px var(--color-brand-soft)' : undefined,
    }}>
      <Handle type="target" position={Position.Left} style={{ opacity: 0 }} />
      <div className="er-table-header">
        <span>📋 {data.code}</span>
        <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 400, opacity: 0.7 }}>
          {data.columnCount} cols
        </span>
      </div>
      <div style={{ padding: '4px 12px', fontSize: 11, color: 'var(--color-text-muted)' }}>
        {data.name}
      </div>
      <Handle type="source" position={Position.Right} style={{ opacity: 0 }} />
    </div>
  )
}

const nodeTypes = { tableNode: TableNode }

// 简单网格布局算法
function layoutNodes(nodes: GraphNode[]): Node<TableNodeData>[] {
  const n = nodes.length
  const cols = Math.ceil(Math.sqrt(n))
  const gapX = 280
  const gapY = 160

  return nodes.map((node, i) => {
    const col = i % cols
    const row = Math.floor(i / cols)
    return {
      id: node.id,
      type: 'tableNode',
      position: { x: col * gapX + 40, y: row * gapY + 40 },
      data: {
        code: node.code,
        name: node.name,
        columnCount: node.column_count,
        isSelected: false,
      },
    }
  })
}

export const ERDiagram: React.FC<ERDiagramProps> = ({ graph, selectedTableId, onNodeClick, loading }) => {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<TableNodeData>>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])

  // 初始化节点和边
  useEffect(() => {
    if (!graph) return

    const layoutedNodes = layoutNodes(graph.nodes)
    const flowEdges: Edge[] = graph.edges.map(e => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.label,
      animated: true,
      style: { stroke: 'var(--color-accent)', strokeWidth: 1.5, strokeDasharray: '5 3' },
      labelStyle: { fontSize: 11, fill: 'var(--color-text-muted)' },
      labelBgStyle: { fill: '#fff', fillOpacity: 0.8 },
      labelBgPadding: [4, 2] as [number, number],
      labelBgBorderRadius: 4,
    }))

    setNodes(layoutedNodes)
    setEdges(flowEdges)
  }, [graph])

  // 更新选中状态
  useEffect(() => {
    setNodes(nds =>
      nds.map(node => ({
        ...node,
        data: { ...node.data, isSelected: node.id === selectedTableId },
      })),
    )
  }, [selectedTableId, setNodes])

  if (loading) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Spin tip="加载 ER 图..." />
      </div>
    )
  }

  if (!graph || graph.nodes.length === 0) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Empty description="暂无 ER 图数据" />
      </div>
    )
  }

  return (
    <div style={{ flex: 1, position: 'relative', background: '#fafbfc' }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={(_, node) => onNodeClick(node.id)}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.2, maxZoom: 1.2 }}
        minZoom={0.2}
        maxZoom={2.5}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#d9dde4" />
        <Controls position="bottom-left" showInteractive={false} />
        <MiniMap
          position="bottom-right"
          nodeColor="#6d28d9"
          maskColor="rgba(255,255,255,0.7)"
          style={{ width: 120, height: 80 }}
        />
      </ReactFlow>

      {/* 图例 */}
      <div style={{
        position: 'absolute',
        top: 12,
        left: 12,
        background: '#fff',
        border: '1px solid #e0e3e8',
        borderRadius: 8,
        padding: '8px 12px',
        fontSize: 12,
        display: 'flex',
        gap: 16,
        boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
        zIndex: 5,
      }}>
        <span style={{ color: 'var(--color-text-muted)' }}>节点: {graph.nodes.length}</span>
        <span style={{ color: 'var(--color-text-muted)' }}>关系: {graph.edges.length}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 16, height: 0, borderTop: '1.5px dashed var(--color-accent)', display: 'inline-block' }}></span>
          <span style={{ color: 'var(--color-text-muted)' }}>外键关系</span>
        </span>
      </div>
    </div>
  )
}
