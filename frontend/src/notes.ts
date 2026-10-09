import type { ModelDetail } from './types'
import { descendantModuleIds } from './modules'

export function diagramNoteCount(model: ModelDetail, moduleId: string | null): number {
  if (moduleId === null) return model.diagram_note_count || 0
  if (moduleId === '') return Math.max(0, (model.diagram_note_count || 0) - (model.modules || [])
    .filter(m => m.parent_id === null).reduce((sum, m) => sum + (m.diagram_note_count || 0), 0))
  return model.modules?.find(m => m.id === moduleId)?.diagram_note_count || 0
}

export function noteDiagramOptions(model: ModelDetail, moduleId: string | null) {
  const modules = model.modules || []
  const ids = moduleId ? descendantModuleIds(modules, moduleId) : new Set<string>()
  const diagrams = (model.diagrams || []).filter(d => d.note_count > 0
    && (moduleId === null || (moduleId === '' ? d.module_id === null : d.module_id !== null && ids.has(d.module_id))))
  return [
    { value: '*', label: '全部来源图' },
    { value: '', label: '未归属图' },
    ...diagrams.map(d => ({ value: `diagram:${d.id}`, label: `${modules.find(m => m.id === d.module_id)?.path || '根目录'} / ${d.name} (${d.note_count})` })),
  ]
}

export function noteSource(model: ModelDetail, note: { module_id: string | null; diagram_id: string | null }) {
  const module = model.modules?.find(m => m.id === note.module_id)?.path || '根目录'
  const diagram = model.diagrams?.find(d => d.id === note.diagram_id)?.name || '未归属图'
  return `${module} / ${diagram}`
}

// Model-object keys isolate reuploads even when the PDM uses the same model/object ids.
export class NotesCache {
  private entries = new Map<string, { data: unknown; weight: number }>()
  private weight = 0
  constructor(private maxEntries = 40, private maxChars = 2_000_000) {}
  get<T>(key: string): T | undefined {
    const item = this.entries.get(key)
    if (!item) return undefined
    this.entries.delete(key)
    this.entries.set(key, item)
    return item.data as T
  }
  set(key: string, data: unknown) {
    const weight = JSON.stringify(data).length
    const previous = this.entries.get(key)
    if (previous) { this.weight -= previous.weight; this.entries.delete(key) }
    if (weight > this.maxChars) return
    while (this.entries.size && (this.entries.size >= this.maxEntries || this.weight + weight > this.maxChars)) {
      const first = this.entries.keys().next().value!
      this.weight -= this.entries.get(first)!.weight
      this.entries.delete(first)
    }
    this.entries.set(key, { data, weight })
    this.weight += weight
  }
}

export const notesCaches = new WeakMap<ModelDetail, NotesCache>()
