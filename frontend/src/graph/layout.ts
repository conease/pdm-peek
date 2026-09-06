import dagre from 'dagre'
import { gridPositions, NODE_WIDTH, NODE_HEIGHT, type LayoutInput, type LayoutPosition } from './layoutTypes'

export function calculateLayout({ nodes, edges, mode }: LayoutInput): LayoutPosition[] {
  if (mode === 'GRID' || nodes.length === 0) return gridPositions(nodes)
  if (mode === 'CIRCLE') {
    const degree = new Map(nodes.map(n => [n.id, 0]))
    edges.forEach(e => {
      if (degree.has(e.source)) degree.set(e.source, degree.get(e.source)! + 1)
      if (degree.has(e.target)) degree.set(e.target, degree.get(e.target)! + 1)
    })
    const sorted = [...nodes].sort((a, b) => degree.get(a.id)! - degree.get(b.id)!)
    const radius = Math.max(320, nodes.length * 260 / (2 * Math.PI))
    return sorted.map((n, i) => {
      const angle = i / nodes.length * Math.PI * 2 - Math.PI / 2
      return { id: n.id, x: radius * Math.cos(angle) - NODE_WIDTH / 2, y: radius * Math.sin(angle) - NODE_HEIGHT / 2 }
    })
  }

  const g = new dagre.graphlib.Graph()
  g.setGraph({
    rankdir: mode,
    nodesep: mode === 'TB' ? 40 : 70,
    ranksep: mode === 'TB' ? 80 : 110,
    marginx: 24,
    marginy: 24,
    acyclicer: 'greedy',
    ranker: 'longest-path',
  })
  g.setDefaultEdgeLabel(() => ({}))
  nodes.forEach(n => g.setNode(n.id, { width: NODE_WIDTH, height: NODE_HEIGHT }))
  edges.forEach(e => {
    if (g.hasNode(e.source) && g.hasNode(e.target)) g.setEdge(e.source, e.target)
  })
  dagre.layout(g)
  return nodes.map(n => {
    const position = g.node(n.id)
    if (!Number.isFinite(position?.x) || !Number.isFinite(position?.y)) {
      throw new Error('布局返回了无效坐标')
    }
    return { id: n.id, x: position.x - NODE_WIDTH / 2, y: position.y - NODE_HEIGHT / 2 }
  })
}
