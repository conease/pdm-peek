import { useState } from 'react'
import { Button, Pagination } from 'antd'
import { ArrowDownOutlined, ArrowUpOutlined, FileTextOutlined } from '@ant-design/icons'
import { fullColumnType, newEditId, type EditColumn, type SaveTable } from '../pdmEditing'

interface Props {
  draft: SaveTable
  onChange: (value: SaveTable) => void
  disabled: boolean
  onApply: () => void
  onUndo?: () => void
  showParameters?: boolean
  dirty?: boolean
  notes?: Set<string>
  onNotes?: (id: string) => void
}

function TypeParameters({ column, label, disabled, onChange }: {
  column: EditColumn; label: string; disabled: boolean; onChange: (patch: Partial<EditColumn>) => void
}) {
  const match = /^(\w+)(?:\s*\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\))?(\s+(?:unsigned|signed|zerofill)(?:\s+zerofill)?)?$/i.exec(fullColumnType(column))
  if (!match) return null
  const [, keyword, first, second, suffix = ''] = match
  const decimal = /^(decimal|numeric|number|fixed|dec)$/i.test(keyword)
  if (!decimal && !/^(n?char|n?varchar|binary|varbinary|tinyint|smallint|mediumint|int|integer|bigint)$/i.test(keyword)) return null
  const length = !decimal && first ? Number(first) : null
  const precision = decimal && first ? Number(first) : null
  const scale = second ? Number(second) : column.scale
  const parameter = (key: 'length' | 'precision' | 'scale', title: string, value: number | null) => (
    <label>{title}<input type="number" min={key === 'scale' ? 0 : 1} step={1} aria-label={label + title}
      disabled={disabled} value={value ?? ''} onChange={e => {
        const n = e.target.valueAsNumber
        if (e.target.value && !Number.isSafeInteger(n)) return
        onChange({ data_type: keyword + suffix, length, precision, scale, [key]: e.target.value ? n : null })
      }} /></label>
  )
  return <div className="pdm-type-params">{decimal
    ? <>{parameter('precision', '总位数', precision)}{parameter('scale', '小数位', scale)}</>
    : parameter('length', '长度', length)}</div>
}

export function TableFields({ draft, onChange, disabled, onApply, onUndo, dirty = true, showParameters, notes, onNotes }: Props) {
  const [page, setPage] = useState(1)
  const { columns, primary_key } = draft
  const pageSize = 50
  const current = Math.min(page, Math.max(1, Math.ceil(columns.length / pageSize)))
  const start = (current - 1) * pageSize
  const edit = (id: string, patch: Partial<EditColumn>) => onChange({
    ...draft, columns: columns.map(col => col.id === id ? { ...col, ...patch } : col),
  })
  const add = () => {
    const col: EditColumn = { id: 'new:' + newEditId(), name: '', code: '', comment: '', data_type: '',
      length: null, precision: null, scale: null, mandatory: false }
    onChange({ ...draft, columns: [...columns, col] })
    setPage(Math.ceil((columns.length + 1) / pageSize))
  }
  const move = (from: number, to: number) => {
    const keys = [...primary_key]
    keys.splice(to, 0, keys.splice(from, 1)[0])
    onChange({ ...draft, primary_key: keys })
  }
  return <section className="pdm-fields" aria-label="字段编辑">
    <div className="pdm-field-actions">
      <Button size="small" disabled={disabled} onClick={add}>新增字段</Button>
      <Button size="small" type="primary" disabled={disabled || !dirty} onClick={onApply}>应用</Button>
      {onUndo && <Button size="small" disabled={disabled || !dirty} onClick={onUndo}>撤销修改</Button>}
    </div>
    {onUndo && dirty && <div className="pdm-dirty-state" role="status">有待应用的修改</div>}
    <div className="pdm-field-scroll">
      <table className="pdm-field-table">
        <thead><tr>{['代码', '名称', '完整类型', ...(showParameters ? ['类型参数'] : []), '非空', '主键', '主键次序', '注释', '操作'].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{columns.slice(start, start + pageSize).map((col, index) => {
          const keyIndex = primary_key.indexOf(col.id)
          const label = `第 ${start + index + 1} 个字段`
          const withoutKey = primary_key.filter(id => id !== col.id)
          return <tr key={col.id}>
            {(['code', 'name', 'data_type'] as const).map((prop, i) => <td key={prop}>
              <input size={1} aria-label={label + ['代码', '名称', '完整类型'][i]} disabled={disabled}
                value={prop === 'data_type' ? fullColumnType(col) : col[prop]}
                onChange={e => edit(col.id, prop === 'data_type'
                  ? { data_type: e.target.value, length: null, precision: null, scale: null }
                  : { [prop]: e.target.value })} />
            </td>)}
            {showParameters && <td><TypeParameters column={col} label={label} disabled={disabled}
              onChange={patch => edit(col.id, patch)} /></td>}
            <td><input type="checkbox" aria-label={label + '非空'} disabled={disabled || keyIndex >= 0}
              checked={col.mandatory || keyIndex >= 0} onChange={e => edit(col.id, { mandatory: e.target.checked })} /></td>
            <td><input type="checkbox" aria-label={label + '主键'} disabled={disabled} checked={keyIndex >= 0}
              onChange={e => onChange({ ...draft, primary_key: e.target.checked ? [...primary_key, col.id] : withoutKey })} /></td>
            <td>{keyIndex >= 0 && <><strong>{keyIndex + 1}</strong>
              <Button size="small" type="text" aria-label={label + '上移主键'} icon={<ArrowUpOutlined />}
                disabled={disabled || keyIndex === 0} onClick={() => move(keyIndex, keyIndex - 1)} />
              <Button size="small" type="text" aria-label={label + '下移主键'} icon={<ArrowDownOutlined />}
                disabled={disabled || keyIndex === primary_key.length - 1} onClick={() => move(keyIndex, keyIndex + 1)} />
            </>}</td>
            <td><textarea rows={1} aria-label={label + '注释'} disabled={disabled} value={col.comment}
              onChange={e => edit(col.id, { comment: e.target.value })} /></td>
            <td><Button size="small" danger type="text" disabled={disabled} aria-label={label + '删除'}
              onClick={() => onChange({ ...draft, columns: columns.filter(c => c.id !== col.id), primary_key: withoutKey })}>删除</Button>
              {notes?.has(col.id) && <Button size="small" type="text" icon={<FileTextOutlined />} aria-label={`查看字段 ${col.code} 的备注`}
                onClick={() => onNotes?.(col.id)} />}</td>
          </tr>
        })}</tbody>
      </table>
    </div>
    {columns.length > pageSize && <Pagination simple size="small" current={current} pageSize={pageSize}
      total={columns.length} showSizeChanger={false} onChange={setPage} />}
  </section>
}
