import type { ERGraph, ModelModule, TableListItem } from './types'

export const EMPTY_MODULES: ModelModule[] = []

// null = entire model; '' = tables directly under the model; otherwise a Package id.
export function descendantModuleIds(modules: ModelModule[], id: string): Set<string> {
  const children = new Map<string, string[]>()
  for (const module of modules) {
    if (module.parent_id !== null) {
      const ids = children.get(module.parent_id) || []
      ids.push(module.id)
      children.set(module.parent_id, ids)
    }
  }
  const result = new Set([id])
  const pending = [id]
  for (let i = 0; i < pending.length; i++) {
    for (const child of children.get(pending[i]) || []) {
      if (!result.has(child)) { result.add(child); pending.push(child) }
    }
  }
  return result
}

export function tablesInModule(tables: TableListItem[], modules: ModelModule[], id: string | null) {
  if (id === null) return tables
  if (id === '') return tables.filter(t => !t.module_id)
  const ids = descendantModuleIds(modules, id)
  return tables.filter(t => t.module_id && ids.has(t.module_id))
}

const graphCache = new WeakMap<ERGraph, Map<string, ERGraph>>()

export function graphInModule(graph: ERGraph, modules: ModelModule[], id: string | null, includeExternal: boolean): ERGraph {
  if (id === null) return graph
  const key = JSON.stringify([id, includeExternal])
  let cache = graphCache.get(graph)
  if (!cache) { cache = new Map(); graphCache.set(graph, cache) }
  const existing = cache.get(key)
  if (existing) return existing
  const moduleIds = descendantModuleIds(modules, id)
  const localIds = new Set(graph.nodes.filter(n => id === '' ? !n.module_id : n.module_id && moduleIds.has(n.module_id)).map(n => n.id))
  const visibleIds = new Set(localIds)
  const edges = graph.edges.filter(e => {
    const sourceLocal = localIds.has(e.source)
    const targetLocal = localIds.has(e.target)
    if (!(includeExternal ? sourceLocal || targetLocal : sourceLocal && targetLocal)) return false
    visibleIds.add(e.source)
    visibleIds.add(e.target)
    return true
  })
  const nodes = graph.nodes.filter(n => visibleIds.has(n.id)).map(n => localIds.has(n.id) ? n : { ...n, external: true })
  const result = { nodes, edges }
  if (cache.size >= 16) cache.delete(cache.keys().next().value!)
  cache.set(key, result)
  return result
}

export interface ModuleTreeNode {
  key: string
  value: string | null
  title: string
  path: string
  count: number
  children?: ModuleTreeNode[]
}

export function moduleTree(modules: ModelModule[], total: number, rootCount: number): ModuleTreeNode[] {
  const byId = new Map(modules.map(m => [m.id, {
    key: `module:${m.id}`, value: m.id, title: m.name, path: m.path,
    count: m.table_count, children: [],
  } as ModuleTreeNode]))
  const roots: ModuleTreeNode[] = [
    { key: 'all', value: null, title: '全部模块', path: '全部模块', count: total },
    { key: 'root', value: '', title: '根目录表', path: '不属于任何 Package 的表', count: rootCount },
  ]
  for (const module of modules) {
    const node = byId.get(module.id)!
    const parent = module.parent_id === null ? undefined : byId.get(module.parent_id)
    if (parent) parent.children!.push(node)
    else roots.push(node)
  }
  return roots
}
