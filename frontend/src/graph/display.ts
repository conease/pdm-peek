import type { Edge, Node } from '@xyflow/react'
import type { ERGraph } from '../types'
import { NODE_WIDTH, NODE_HEIGHT } from './layoutTypes'

export interface NodeData extends Record<string, unknown> {
  label: string
  name: string
  columnCount: number
  fkCount: number
  compact: boolean
  highlighted: boolean
  dimmed: boolean
  external?: boolean
  module?: string | null
  notesCount?: number
}

export type ERNode = Node<NodeData, 'er'>

export function buildGraph(graph: ERGraph, compact: boolean) {
  const ids = new Set(graph.nodes.map(n => n.id))
  const edgeMap = new Map<string, Edge>()
  const adjacency = new Map<string, Set<string>>()
  const outgoing = new Map<string, number>()
  graph.edges.forEach(e => {
    if (!ids.has(e.source) || !ids.has(e.target)) return
    const key = JSON.stringify([e.source, e.target])
    if (edgeMap.has(key)) return
    edgeMap.set(key, { id: key, source: e.source, target: e.target, type: 'rela', animated: false })
    outgoing.set(e.source, (outgoing.get(e.source) || 0) + 1)
    if (!adjacency.has(e.source)) adjacency.set(e.source, new Set())
    if (!adjacency.has(e.target)) adjacency.set(e.target, new Set())
    adjacency.get(e.source)!.add(e.target)
    adjacency.get(e.target)!.add(e.source)
  })
  const columns = Math.max(1, Math.ceil(Math.sqrt(graph.nodes.length)))
  const nodes: ERNode[] = graph.nodes.map((n, i) => ({
    id: n.id, type: 'er', position: { x: i % columns * 260, y: Math.floor(i / columns) * 160 },
    width: NODE_WIDTH, height: NODE_HEIGHT,
    data: {
      label: n.code, name: n.name, columnCount: n.column_count, fkCount: outgoing.get(n.id) || 0,
      compact, highlighted: false, dimmed: false, external: n.external, module: n.module,
      notesCount: n.notes_count || 0,
    },
  }))
  return { nodes, edges: Array.from(edgeMap.values()), adjacency }
}

// Keep unchanged node/data references so a pointer move does not re-render every card.
export function highlightNodes(nodes: ERNode[], focus: string | null, neighbors: Set<string>): ERNode[] {
  let changed = false
  const result = nodes.map(n => {
    const highlighted = n.id === focus
    const dimmed = Boolean(focus && !highlighted && !neighbors.has(n.id))
    if (n.data.highlighted === highlighted && n.data.dimmed === dimmed) return n
    changed = true
    return { ...n, data: { ...n.data, highlighted, dimmed } }
  })
  return changed ? result : nodes
}

const edgeStyles = {
  normal: { stroke: '#94a3b8', strokeWidth: 1.5, opacity: 1 },
  focus: { stroke: '#2563eb', strokeWidth: 2.8, opacity: 1 },
  neighbor: { stroke: '#60a5fa', strokeWidth: 1.8, opacity: 1 },
  dimmed: { stroke: '#d9dde5', strokeWidth: 1, opacity: 0.25 },
}

export function highlightEdges(edges: Edge[], focus: string | null, neighbors: Set<string>, compact: boolean): Edge[] {
  let changed = false
  const result = edges.map(e => {
    const onFocus = Boolean(focus && (e.source === focus || e.target === focus))
    const style = !focus ? edgeStyles.normal : onFocus ? edgeStyles.focus
      : neighbors.has(e.source) && neighbors.has(e.target) ? edgeStyles.neighbor : edgeStyles.dimmed
    const animated = onFocus && !compact
    if (e.style === style && e.animated === animated) return e
    changed = true
    return { ...e, style, animated }
  })
  return changed ? result : edges
}

const neighborhoodCache = new WeakMap<ERGraph, Map<string, ERGraph>>()

export function neighborhood(graph: ERGraph, id: string): ERGraph {
  let cached = neighborhoodCache.get(graph)
  if (!cached) {
    cached = new Map()
    neighborhoodCache.set(graph, cached)
  }
  const existing = cached.get(id)
  if (existing) return existing
  const ids = new Set([id])
  graph.edges.forEach(e => {
    if (e.source === id) ids.add(e.target)
    if (e.target === id) ids.add(e.source)
  })
  const result = { nodes: graph.nodes.filter(n => ids.has(n.id)), edges: graph.edges.filter(e => ids.has(e.source) && ids.has(e.target)) }
  // Keep only a few recent subgraphs; their identities also retain cached layouts across tab switches.
  if (cached.size >= 8) cached.delete(cached.keys().next().value!)
  cached.set(id, result)
  return result
}
