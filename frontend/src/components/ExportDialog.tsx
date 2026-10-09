import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Radio, Select, Space, Spin, Table, Tag, App } from 'antd'
import { DownloadOutlined } from '@ant-design/icons'
import type { ModelDetail, TableListItem } from '../types'
import type { ExportOptions, ExportPreview } from '../exportOptions'
import { exportOptionsKey } from '../exportOptions'
import { DDL_DIALECTS, EXPORT_FORMATS, downloadExport, exportErrorMessage, previewExport } from '../api'

export function ExportDialog({ model, initial, onClose }: {
  model: ModelDetail
  initial: ExportOptions
  onClose: () => void
}) {
  const { message } = App.useApp()
  const [options, setOptions] = useState(initial)
  const [query, setQuery] = useState('')
  const [preview, setPreview] = useState<{ key: string; data: ExportPreview } | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [downloading, setDownloading] = useState(false)
  const downloadController = useRef<AbortController | null>(null)
  const key = exportOptionsKey(options)
  // A previous preview must never enable downloading after an option changes.
  const ready = preview?.key === key ? preview.data : null
  const patch = (changes: Partial<ExportOptions>) => setOptions(current => ({ ...current, ...changes }))

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    setPreview(null)
    const timer = window.setTimeout(() => {
      previewExport(model.id, options, controller.signal).then(data => {
        if (!controller.signal.aborted) setPreview({ key, data })
      }).catch(async cause => {
        const text = await exportErrorMessage(cause)
        if (!controller.signal.aborted) setError(text)
      })
    }, 180)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [model, options, key, retry])

  useEffect(() => () => downloadController.current?.abort(), [])

  const filteredTables = useMemo(() => {
    const q = query.trim().toLowerCase()
    return model.tables.filter(t => !q || [t.code, t.name, t.module, t.comment].some(v => v?.toLowerCase().includes(q)))
  }, [model, query])
  const moduleOptions = useMemo(() => [
    { value: '', label: '根目录表' },
    ...(model.modules || []).map(m => ({ value: m.id, label: m.path })),
  ], [model])
  const addedIds = useMemo(() => new Set(ready?.added_table_ids || []), [ready])
  const columns = [
    { title: '表', dataIndex: 'code', render: (code: string, table: TableListItem) => <div>
      <strong>{code}</strong> {addedIds.has(table.id) && <Tag color="blue">补齐依赖</Tag>}
      <div className="export-muted">{table.name}</div>
    </div> },
    { title: '所属模块', dataIndex: 'module', render: (value: string | null) => value || '根目录表', ellipsis: true },
    { title: '字段', dataIndex: 'column_count', width: 60 },
  ]

  const download = async () => {
    if (!ready?.summary.tables || downloading) return
    const controller = new AbortController()
    downloadController.current = controller
    setDownloading(true)
    setError('')
    try {
      await downloadExport(model.id, options, ready.preview_token, controller.signal)
      if (!controller.signal.aborted) message.success('导出文件已生成')
    } catch (cause) {
      const text = await exportErrorMessage(cause)
      if (!controller.signal.aborted) {
        setPreview(null)
        setError(text)
      }
    } finally {
      if (!controller.signal.aborted) setDownloading(false)
    }
  }

  return <Modal open title="导出模型" width={800} onCancel={onClose} maskClosable={!downloading}
    closable={!downloading} keyboard={!downloading} className="export-dialog"
    footer={<Space>
      <Button onClick={onClose} disabled={downloading}>关闭</Button>
      <Button type="primary" icon={<DownloadOutlined />} onClick={download} loading={downloading}
        disabled={!ready?.summary.tables || !!error}>下载{ready ? `（${ready.summary.tables} 张表）` : ''}</Button>
    </Space>}>
    <div className="export-form">
      <div className="export-field">
        <span id="export-scope-label">导出范围</span>
        <Radio.Group aria-labelledby="export-scope-label" value={options.scope} disabled={downloading}
          onChange={e => patch({ scope: e.target.value })}>
          <Radio value="all">整库</Radio><Radio value="module">按模块</Radio><Radio value="tables">选择表</Radio>
        </Radio.Group>
      </div>
      {options.scope === 'module' && <div className="export-field">
        <label htmlFor="export-module">模块</label>
        <Select id="export-module" value={options.module_id ?? ''} options={moduleOptions} showSearch
          optionFilterProp="label" disabled={downloading} onChange={module_id => patch({ module_id })} />
        <Checkbox checked={options.include_descendants} disabled={downloading || !options.module_id}
          onChange={e => patch({ include_descendants: e.target.checked })}>包含子模块</Checkbox>
      </div>}
      {options.scope === 'tables' && <div className="export-table-picker">
        <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 8 }}>
          <Input.Search aria-label="筛选可选表" placeholder="按表名、代码、模块筛选" value={query} allowClear
            disabled={downloading} onChange={e => setQuery(e.target.value)} />
          <Button size="small" disabled={downloading || !options.table_ids.length} onClick={() => patch({ table_ids: [] })}>清空选择</Button>
        </Space>
        <Table<TableListItem> rowKey="id" size="small" columns={columns} dataSource={filteredTables}
          pagination={{ pageSize: 6, showSizeChanger: false, hideOnSinglePage: true }}
          rowSelection={{ selectedRowKeys: options.table_ids, preserveSelectedRowKeys: true,
            getCheckboxProps: table => ({ disabled: downloading, 'aria-label': `选择 ${table.code}（${table.module || '根目录表'}）` }),
            onChange: keys => patch({ table_ids: keys.map(String) }) }} />
        <div className="export-muted">已选择 {options.table_ids.length} 张表；勾选会跨页保留，选择一张即可导出单表。</div>
      </div>}
      <div className="export-field">
        <label htmlFor="export-format">文件格式</label>
        <Select id="export-format" value={options.format} disabled={downloading}
          options={[...EXPORT_FORMATS, { value: 'sql', label: 'SQL (.sql)' }]}
          onChange={format => patch({ format })} />
      </div>
      {options.format === 'sql' ? <>
        <div className="export-field">
          <label htmlFor="export-dialect">SQL 方言</label>
          <Select id="export-dialect" value={options.dialect} options={DDL_DIALECTS} disabled={downloading}
            onChange={dialect => patch({ dialect })} />
        </div>
        <div className="export-field">
          <label htmlFor="export-foreign-keys">外键处理</label>
          <Select id="export-foreign-keys" value={options.foreign_keys} disabled={downloading}
            onChange={foreign_keys => patch({ foreign_keys })} options={[
              { value: 'internal', label: '仅范围内外键' },
              { value: 'preserve', label: '保留外部外键（依赖表需已存在）' },
              { value: 'expand', label: '补齐依赖表（递归包含被引用表）' },
            ]} />
        </div>
        <Checkbox checked={options.include_drop} disabled={downloading}
          onChange={e => patch({ include_drop: e.target.checked })}>包含 DROP TABLE（运行 SQL 时会删除已有表）</Checkbox>
      </> : <div className="export-muted">包含完整字段、索引、注释和双向关系；跨范围关系会标明关联表未包含。</div>}

      <div className="export-preview" aria-live="polite">
        {error ? <Alert type="error" showIcon message={error}
          action={<Button size="small" onClick={() => setRetry(n => n + 1)}>重新预览</Button>} /> : !ready ? (
          <Space><Spin size="small" />正在计算导出范围…</Space>
        ) : <>
          <strong>范围：{ready.scope_label}</strong>
          <div className="export-counts">
            <span><b>{ready.summary.tables}</b> 张表</span><span><b>{ready.summary.columns}</b> 个字段</span>
            <span><b>{ready.summary.references}</b> {options.format === 'sql' ? '条外键约束' : '条关系'}</span>
            <span><b>{ready.external_dependencies.length}</b> 张外部依赖表</span>
          </div>
          {!!ready.added_table_ids.length && <Alert type="info" showIcon
            message={`原选 ${ready.requested_table_count} 张表，自动补齐 ${ready.added_table_ids.length} 张依赖表`} />}
          {!ready.summary.tables && <Alert type="info" showIcon message="当前范围没有表，请调整模块或勾选表。" />}
          {options.format !== 'sql' && !!ready.external_tables.length && <div className="export-muted">
            {ready.external_references} 条跨范围关系涉及 {ready.external_tables.length} 张未导出的表（含引用与被引用）。
          </div>}
          {ready.warnings.map(text => <Alert key={text} type="warning" showIcon message={text} />)}
          {!!ready.summary.tables && <details>
            <summary>核对导出表清单（{ready.summary.tables}）</summary>
            <Table<TableListItem> rowKey="id" size="small" columns={columns} dataSource={ready.tables}
              pagination={{ pageSize: 6, showSizeChanger: false, hideOnSinglePage: true }} />
          </details>}
          {!!ready.external_dependencies.length && <details>
            <summary>查看外部依赖表（{ready.external_dependencies.length}）</summary>
            <Table<TableListItem> rowKey="id" size="small" columns={columns} dataSource={ready.external_dependencies}
              pagination={{ pageSize: 6, showSizeChanger: false, hideOnSinglePage: true }} />
          </details>}
        </>}
      </div>
    </div>
  </Modal>
}
