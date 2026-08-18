// PDM Viewer 前端类型定义 — 与后端 API 契约一致

export interface Summary {
  tables: number
  columns: number
  references: number
  views: number
}

export interface UploadResponse {
  model_id: string
  name: string
  code: string
  dbms: string
  summary: Summary
}

export interface ColumnData {
  id: string
  name: string
  code: string
  data_type: string
  length: number | null
  nullable: boolean
  is_pk: boolean
  comment: string | null
}

export interface IndexData {
  id: string
  name: string
  code: string
  columns: string[]
  unique: boolean
}

export interface JoinMapping {
  column: string
  target_column: string
}

export interface ReferenceOut {
  id: string
  name: string
  target_table: string
  target_table_id: string
  joins: JoinMapping[]
}

export interface ReferenceIn {
  id: string
  name: string
  source_table: string
  source_table_id: string
  joins: JoinMapping[]
}

export interface TableListItem {
  id: string
  name: string
  code: string
  comment: string | null
  module: string | null
  column_count: number
}

export interface TableDetail {
  id: string
  name: string
  code: string
  comment: string | null
  module: string | null
  columns: ColumnData[]
  indexes: IndexData[]
  references_out: ReferenceOut[]
  references_in: ReferenceIn[]
}

export interface ModelDetail {
  id: string
  name: string
  code: string
  dbms: string
  created_at: string
  summary: Summary
  tables: TableListItem[]
}

export interface GraphNode {
  id: string
  name: string
  code: string
  column_count: number
  module: string | null
}

export interface GraphEdge {
  id: string
  source: string
  target: string
  source_column: string
  target_column: string
  label: string
}

export interface ERGraph {
  nodes: GraphNode[]
  edges: GraphEdge[]
}
