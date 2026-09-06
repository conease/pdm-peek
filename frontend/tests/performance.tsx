import React, { useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { ERDiagram } from '../src/components/ERDiagram'
import { ModelTree } from '../src/components/ModelTree'
import { TableListView } from '../src/components/TableListView'
import '../src/styles/global.css'

let workerCount = 0
let layoutMs = 0
const NativeWorker = window.Worker
window.Worker = class extends NativeWorker {
  constructor(url: string | URL, options?: WorkerOptions) {
    super(url, options)
    workerCount++
    const started = performance.now()
    this.addEventListener('message', () => { layoutMs = Math.round(performance.now() - started) })
  }
}

// Synthetic data only. Open /tests/performance.html with npm run dev.
const tables = Array.from({ length: 1000 }, (_, i) => ({
  id: `perf_${i}`, code: `perf_table_${String(i).padStart(4, '0')}`, name: `模拟表 ${i}`,
  comment: null, module: null, column_count: 20,
}))
const graph = {
  nodes: tables,
  edges: tables.slice(1).map((t, i) => ({
    id: `ref_${i}`, source: t.id, target: tables[Math.floor(i / 3)].id,
    source_column: 'parent_id', target_column: 'id', label: 'FK',
  })),
}

function PerformanceCheck() {
  const [view, setView] = useState('list')
  const [selected, setSelected] = useState<string | null>(null)
  const [ticks, setTicks] = useState(0)
  const [stats, setStats] = useState({ workerCount: 0, layoutMs: 0 })
  useEffect(() => {
    const timer = window.setInterval(() => setStats({ workerCount, layoutMs }), 200)
    return () => window.clearInterval(timer)
  }, [])
  return <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
    <div style={{ padding: 12, display: 'flex', gap: 12 }}>
      <b>1000 表 / 999 关系</b>
      <span data-testid="layout-stats">布局任务 {stats.workerCount} · 最近耗时 {stats.layoutMs} ms</span>
      <button onClick={() => setView('list')}>测试表列表</button>
      <button onClick={() => setView('er')}>测试 ER 图</button>
      <button onClick={() => setTicks(value => value + 1)}>响应计数 {ticks}</button>
    </div>
    <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
      <ModelTree tables={tables} selectedId={selected} onSelect={setSelected} modelId={null} />
      {view === 'list'
        ? <TableListView tables={tables} selectedId={selected} onSelect={setSelected} />
        : <ERDiagram graph={graph} selectedTableId={selected} onNodeClick={setSelected} />}
    </div>
  </div>
}
const root = createRoot(document.getElementById('root')!)
root.render(<React.StrictMode><PerformanceCheck /></React.StrictMode>)
if (import.meta.hot) import.meta.hot.dispose(() => { root.unmount(); window.Worker = NativeWorker })
