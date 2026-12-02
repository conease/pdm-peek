import axios from 'axios'
import type { EditableTable, EditPreview, PdmEdit } from '../pdmEditing'
import type { ExportOptions, ExportPreview } from '../exportOptions'
import type {
  UploadResponse,
  ModelDetail,
  TableDetail,
  ERGraph,
  SearchTableResult,
  TableNotes, ObjectNotes, DiagramNotesPage, DiagramNoteDetail,
} from '../types'

const api = axios.create({
  baseURL: '/api/v1',
})

export async function getTableNotes(modelId: string, tableId: string, revision: string, signal: AbortSignal): Promise<TableNotes> {
  const { data } = await api.get(`/models/${encodeURIComponent(modelId)}/tables/${encodeURIComponent(tableId)}/notes`, { params: { revision }, signal })
  return data
}

export async function getColumnNotes(modelId: string, tableId: string, columnId: string, revision: string, signal: AbortSignal): Promise<ObjectNotes> {
  const { data } = await api.get(`/models/${encodeURIComponent(modelId)}/tables/${encodeURIComponent(tableId)}/columns/${encodeURIComponent(columnId)}/notes`, { params: { revision }, signal })
  return data
}

export async function getDiagramNotes(modelId: string, revision: string, moduleId: string | null, diagramId: string | null, offset: number, limit: number, signal: AbortSignal): Promise<DiagramNotesPage> {
  const { data } = await api.get(`/models/${encodeURIComponent(modelId)}/diagram-notes`, {
    params: { revision, module_id: moduleId ?? undefined, diagram_id: diagramId ?? undefined, offset, limit }, signal,
  })
  return data
}

export async function getDiagramNote(modelId: string, noteId: string, revision: string, signal: AbortSignal): Promise<DiagramNoteDetail> {
  const { data } = await api.get(`/models/${encodeURIComponent(modelId)}/diagram-notes/${encodeURIComponent(noteId)}`, { params: { revision }, signal })
  return data
}

export async function uploadPdm(file: File): Promise<UploadResponse> {
  const formData = new FormData()
  formData.append('file', file)
  const { data } = await api.post<UploadResponse>('/pdm/upload', formData)
  return data
}

export async function loadSamplePdm(): Promise<UploadResponse> {
  const { data } = await api.post<UploadResponse>('/pdm/load-sample')
  return data
}

export async function getModel(modelId: string): Promise<ModelDetail> {
  const { data } = await api.get<ModelDetail>(`/models/${modelId}`)
  return data
}

export async function getTable(modelId: string, tableId: string, signal?: AbortSignal): Promise<TableDetail> {
  if (!tableId) throw new Error('tableId 不能为空')
  const { data } = await api.get<TableDetail>(`/tables/${encodeURIComponent(tableId)}`, { params: { model_id: modelId }, signal })
  return data
}

export async function getGraph(modelId: string, signal?: AbortSignal): Promise<ERGraph> {
  const { data } = await api.get<ERGraph>(`/models/${modelId}/graph`, { signal })
  return data
}

/**
 * 跨表 + 跨字段搜索。空字符串直接 resolve 空数组不走网络。
 */
export async function searchTables(modelId: string, q: string, signal?: AbortSignal, moduleId?: string | null): Promise<SearchTableResult[]> {
  const query = (q || '').trim()
  if (!query) return []
  const { data } = await api.get<SearchTableResult[]>(`/models/${modelId}/search`, {
    params: { q: query, limit: 200, module_id: moduleId },
    signal,
  })
  return data
}

// ---------------- DDL ----------------

export type DdlDialect = 'mysql' | 'postgresql' | 'oracle' | 'sqlserver' | 'sqlite'

export const DDL_DIALECTS: { value: DdlDialect; label: string }[] = [
  { value: 'mysql', label: 'MySQL 8.x' },
  { value: 'postgresql', label: 'PostgreSQL' },
  { value: 'oracle', label: 'Oracle' },
  { value: 'sqlserver', label: 'SQL Server' },
  { value: 'sqlite', label: 'SQLite' },
]

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function pickFilename(contentDisposition: string | undefined, fallback: string): string {
  if (!contentDisposition) return fallback
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition)
  if (utf8Match) {
    try { return decodeURIComponent(utf8Match[1]) } catch { /* fallthrough */ }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(contentDisposition)
  return plainMatch ? plainMatch[1] : fallback
}

/** 下载模型的 DDL SQL 文件（整库） */
export async function downloadModelDdl(modelId: string, dialect: DdlDialect) {
  const { data, headers } = await api.get(`/models/${modelId}/ddl`, {
    params: { dialect },
    responseType: 'blob',
  })
  const name = pickFilename(headers['content-disposition'], `model_${dialect}.sql`)
  triggerDownload(data as Blob, name)
}

/** 返回单表 DDL 的纯文本，用来 Inspector 里预览和复制 */
export async function fetchTableDdl(modelId: string | null | undefined, tableId: string, dialect: DdlDialect, signal?: AbortSignal): Promise<string> {
  if (!tableId) throw new Error('tableId 不能为空')
  const { data } = await api.get(`/tables/${encodeURIComponent(tableId)}/ddl`, {
    params: { dialect, model_id: modelId },
    signal,
    responseType: 'text',
  })
  return data as unknown as string
}

// ---------------- 全格式导出 ----------------

export type ExportFormat = 'json' | 'md' | 'xlsx' | 'csv'

export const EXPORT_FORMATS: { value: ExportFormat; label: string; media: string }[] = [
  { value: 'xlsx', label: 'Excel (.xlsx)', media: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  { value: 'csv', label: 'CSV (.zip)', media: 'application/zip' },
  { value: 'md', label: 'Markdown (.md)', media: 'text/markdown' },
  { value: 'json', label: 'JSON (.json)', media: 'application/json' },
]

/** 按格式导出整个模型并触发浏览器下载 */
export async function downloadModelExport(modelId: string, format: ExportFormat) {
  const { data, headers } = await api.get(`/models/${modelId}/export/${format}`, {
    responseType: 'blob',
  })
  const extMap: Record<ExportFormat, string> = { xlsx: 'xlsx', csv: 'zip', md: 'md', json: 'json' }
  const name = pickFilename(headers['content-disposition'], `model.${extMap[format]}`)
  triggerDownload(data as Blob, name)
}

export async function previewExport(modelId: string, options: ExportOptions, signal?: AbortSignal): Promise<ExportPreview> {
  const { data } = await api.post<ExportPreview>(`/models/${modelId}/export/preview`, options, { signal })
  return data
}

export async function downloadExport(modelId: string, options: ExportOptions, previewToken: string, signal?: AbortSignal) {
  const { data, headers } = await api.post(`/models/${modelId}/export`, {
    ...options, preview_token: previewToken,
  }, { responseType: 'blob', signal })
  if (signal?.aborted) return
  const ext = options.format === 'csv' ? 'zip' : options.format
  triggerDownload(data as Blob, pickFilename(headers['content-disposition'], `export.${ext}`))
}

// Blob downloads also return JSON error bodies; surface the server's actual explanation.
export async function exportErrorMessage(error: unknown): Promise<string> {
  if (axios.isAxiosError(error)) {
    let data = error.response?.data
    if (data instanceof Blob) {
      try { data = JSON.parse(await data.text()) } catch { /* use generic message below */ }
    }
    if (typeof data?.detail === 'string') return data.detail
    if (Array.isArray(data?.detail)) return '导出参数无效，请检查选择后重试'
    return error.message || '导出失败，请重试'
  }
  return error instanceof Error ? error.message : '导出失败，请重试'
}

export async function fetchSamplePdm(): Promise<File> {
  const { data } = await api.get<Blob>('/pdm/sample', { responseType: 'blob' })
  return new File([data], 'sample.pdm')
}

export async function restorePdm(file: Blob, name: string): Promise<ModelDetail> {
  const form = new FormData()
  form.append('file', file, name)
  const { data } = await api.post<ModelDetail>('/pdm/restore', form)
  return data
}

export async function getEditableTable(modelId: string, tableId: string, signal?: AbortSignal): Promise<EditableTable> {
  const { data } = await api.get<EditableTable>(`/models/${modelId}/tables/${encodeURIComponent(tableId)}/editing`, { signal })
  return data
}

export async function editPdm(file: Blob, name: string, change: PdmEdit, editId: string, confirmation?: string): Promise<
  { file: Blob; modelId: string } | EditPreview
> {
  const form = new FormData()
  form.append('file', file, name)
  form.append('change', JSON.stringify(change))
  form.append('edit_id', editId)
  if (confirmation) form.append('confirmation', confirmation)
  const { data, headers } = await api.post<Blob>('/pdm/edit', form, { responseType: 'blob' })
  if (data.type.startsWith('application/json')) return JSON.parse(await data.text()) as EditPreview
  return { file: data, modelId: headers['x-pdm-model-id'] }
}
