export interface EditColumn {
  id: string
  name: string
  code: string
  comment: string
  data_type: string
  length: number | null
  precision: number | null
  scale: number | null
  mandatory: boolean
}

export interface SaveTable {
  kind: 'save_table'
  table_id: string | null
  module_id: string | null
  diagram_id: string | null
  name: string
  code: string
  comment: string
  columns: EditColumn[]
  primary_key: string[]
}

export interface SaveReference {
  kind: 'save_reference'
  reference_id: string | null
  parent_table_id: string
  child_table_id: string
  parent_key_id: string
  name: string
  code: string
  child_columns: string[]
  diagram_id: string | null
}

export interface DeleteObject {
  kind: 'delete'
  object_type: 'Table' | 'Reference'
  id: string
}

export type PdmEdit = SaveTable | SaveReference | DeleteObject

export interface EditableTable {
  columns: EditColumn[]
  primary_key: string[]
  keys: { id: string; name: string; code: string; column_ids: string[] }[]
  references: {
    id: string
    name: string
    code: string
    parent_table_id: string
    parent_key_id: string | null
    joins: { column1_id: string; column2_id: string }[]
  }[]
}

export interface EditPreview {
  impacts: string[]
  confirmation: string
}

export function newEditId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const parts = Array.from(bytes, byte => byte.toString(16).padStart(2, '0'))
  return [parts.slice(0, 4), parts.slice(4, 6), parts.slice(6, 8), parts.slice(8, 10), parts.slice(10)]
    .map(part => part.join('')).join('-')
}

/** Keep the XML declaration and separate dimensions intact until the type cell changes. */
export function fullColumnType(column: EditColumn): string {
  const { data_type, length, precision, scale } = column
  if (precision !== null) {
    const dimensions = scale === null ? String(precision) : `${precision},${scale}`
    // A declaration may contain the precision while a separate attribute carries the scale.
    if (!data_type.includes('(') || (scale !== null && /^\w+\s*\(\s*\d+\s*\)/.test(data_type))) {
      return data_type.replace(/^(\w+)(?:\s*\(\s*\d+\s*\))?/, `$1(${dimensions})`)
    }
  }
  if (length !== null && !data_type.includes('(')) {
    return data_type.replace(/^(\w+)/, `$1(${length})`)
  }
  return data_type
}
