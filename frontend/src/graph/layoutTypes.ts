export type LayoutMode = 'LR' | 'TB' | 'CIRCLE' | 'GRID'

export const NODE_WIDTH = 220
export const NODE_HEIGHT = 96
export const LARGE_MODEL_TABLES = 500
export const LARGE_MODEL_EDGES = 1000

export interface LayoutInput {
  mode: LayoutMode
  nodes: Array<{ id: string; label: string }>
  edges: Array<{ source: string; target: string }>
}

export interface LayoutPosition {
  id: string
  x: number
  y: number
}

export type LayoutReply = { positions: LayoutPosition[] } | { error: string }

// Also used as a cheap fallback if a worker cannot start.
export function gridPositions(nodes: LayoutInput['nodes']): LayoutPosition[] {
  const cols = Math.max(1, Math.ceil(Math.sqrt(nodes.length)))
  return [...nodes].sort((a, b) => a.label.localeCompare(b.label, 'zh-CN')).map((node, i) => ({
    id: node.id,
    x: (i % cols) * 260,
    y: Math.floor(i / cols) * 160,
  }))
}
