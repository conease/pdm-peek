import axios from 'axios'
import type {
  UploadResponse,
  ModelDetail,
  TableDetail,
  ERGraph,
  SearchTableResult,
} from '../types'

const api = axios.create({
  baseURL: '/api/v1',
})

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

export async function getTable(tableId: string, signal?: AbortSignal): Promise<TableDetail> {
  if (!tableId) throw new Error('tableId 不能为空')
  const { data } = await api.get<TableDetail>(`/tables/${tableId}`, { signal })
  return data
}

export async function getGraph(modelId: string, signal?: AbortSignal): Promise<ERGraph> {
  const { data } = await api.get<ERGraph>(`/models/${modelId}/graph`, { signal })
  return data
}

/**
 * 跨表 + 跨字段搜索。空字符串直接 resolve 空数组不走网络。
 */
export async function searchTables(modelId: string, q: string, signal?: AbortSignal): Promise<SearchTableResult[]> {
  const query = (q || '').trim()
  if (!query) return []
  const { data } = await api.get<SearchTableResult[]>(`/models/${modelId}/search`, {
    params: { q: query, limit: 200 },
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

function triggerDownload(blob: Blob, filename: string) {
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
export async function fetchTableDdl(tableId: string, dialect: DdlDialect, signal?: AbortSignal): Promise<string> {
  if (!tableId) throw new Error('tableId 不能为空')
  const { data } = await api.get(`/tables/${tableId}/ddl`, {
    params: { dialect },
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
