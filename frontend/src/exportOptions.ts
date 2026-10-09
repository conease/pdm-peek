import type { DdlDialect, ExportFormat } from './api'
import type { Summary, TableListItem } from './types'

export interface ExportOptions {
  format: ExportFormat | 'sql'
  scope: 'all' | 'module' | 'tables'
  module_id: string | null
  include_descendants: boolean
  table_ids: string[]
  dialect: DdlDialect
  foreign_keys: 'internal' | 'preserve' | 'expand'
  include_drop: boolean
}

export interface ExportPreview {
  scope_label: string
  summary: Summary
  requested_table_count: number
  added_table_ids: string[]
  tables: TableListItem[]
  internal_references: number
  external_references: number
  external_dependencies: TableListItem[]
  external_tables: TableListItem[]
  warnings: string[]
  preview_token: string
}

export function createExportOptions(overrides: Partial<ExportOptions> = {}): ExportOptions {
  return {
    format: 'xlsx', scope: 'all', module_id: '', include_descendants: true,
    table_ids: [], dialect: 'mysql', foreign_keys: 'internal', include_drop: false,
    ...overrides,
  }
}

export function exportOptionsKey(options: ExportOptions) {
  return JSON.stringify(options)
}
