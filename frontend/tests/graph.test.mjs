import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer as createHttpServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'

// Use the existing Vite/TypeScript toolchain; no extra test dependencies or listening port.
const cacheDir = await mkdtemp(join(tmpdir(), 'pdm-graph-tests-'))
const server = await createServer({
  configFile: false, cacheDir,
  server: { middlewareMode: true, hmr: { server: createHttpServer() }, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})
after(async () => {
  await server.close()
  await rm(cacheDir, { recursive: true, force: true })
})
const { calculateLayout } = await server.ssrLoadModule('/src/graph/layout.ts')
const { buildGraph, highlightNodes, highlightEdges, neighborhood } = await server.ssrLoadModule('/src/graph/display.ts')
const { descendantModuleIds, tablesInModule, graphInModule, moduleTree } = await server.ssrLoadModule('/src/modules.ts')
const { diagramNoteCount, noteDiagramOptions, noteSource, NotesCache, notesCaches } = await server.ssrLoadModule('/src/notes.ts')

const { fullColumnType } = await server.ssrLoadModule('/src/pdmEditing.ts')

test('editable declarations display separate dimensions without rewriting their source', () => {
  for (const [data_type, length, precision, scale, expected] of [
    ['varchar', 64, null, null, 'varchar(64)'],
    ['decimal unsigned', null, 12, 4, 'decimal(12,4) unsigned'],
    ['decimal(12)', null, 12, 0, 'decimal(12,0)'],
    ['DECIMAL(12, 4)', null, 12, 4, 'DECIMAL(12, 4)'],
    ['bigint unsigned', 19, null, null, 'bigint(19) unsigned'],
    ["enum('a','b')", null, null, null, "enum('a','b')"],
  ]) {
    const column = Object.freeze({ data_type, length, precision, scale })
    assert.equal(fullColumnType(column), expected)
  }
})

const graph = {
  nodes: ['a', 'b', 'c', 'isolated'].map(id => ({ id, code: id, name: id, column_count: 5, module: null })),
  edges: [
    { id: 'ab', source: 'a', target: 'b' },
    { id: 'ab2', source: 'a', target: 'b' },
    { id: 'bc', source: 'b', target: 'c' },
    { id: 'ca', source: 'c', target: 'a' },
    { id: 'missing', source: 'a', target: 'missing' },
  ],
}

test('note scope counts and source diagrams preserve nested-module identity and root notes', () => {
  const model = { diagram_note_count: 6, modules: [
    { id: 'a', parent_id: null, path: '订单', diagram_note_count: 4 },
    { id: 'child', parent_id: 'a', path: '订单 / 公共', diagram_note_count: 1 },
    { id: 'b', parent_id: null, path: '公共', diagram_note_count: 1 },
  ], diagrams: [
    { id: 'd1', name: '说明图', module_id: 'child', note_count: 1 },
    { id: 'd2', name: '说明图', module_id: 'b', note_count: 1 },
    { id: 'd0', name: '根图', module_id: null, note_count: 0 },
  ] }
  assert.equal(diagramNoteCount(model, null), 6)
  assert.equal(diagramNoteCount(model, ''), 1)
  assert.equal(diagramNoteCount(model, 'a'), 4)
  assert.equal(diagramNoteCount(model, 'missing'), 0)
  assert.deepEqual(noteDiagramOptions(model, 'a').map(o => o.value), ['*', '', 'diagram:d1'])
  assert.deepEqual(noteDiagramOptions(model, 'b').map(o => o.value), ['*', '', 'diagram:d2'])
  assert.equal(noteSource(model, { module_id: 'child', diagram_id: 'd1' }), '订单 / 公共 / 说明图')
  assert.equal(noteSource(model, { module_id: null, diagram_id: null }), '根目录 / 未归属图')
})

test('note cache isolates reuploaded models and bounds long-note memory', () => {
  const oldModel = { id: 'same-model', created_at: 'old' }
  const newModel = { id: 'same-model', created_at: 'new' }
  const cache = new NotesCache(2, 100)
  notesCaches.set(oldModel, cache)
  cache.set('a', { text: '旧备注' })
  assert.equal(notesCaches.get(newModel), undefined)
  cache.set('b', { text: '第二条' })
  cache.get('a')
  cache.set('c', { text: '新内容' })
  assert.equal(cache.get('b'), undefined)
  assert.equal(cache.get('a').text, '旧备注')
  cache.set('oversized', { text: 'x'.repeat(101) })
  assert.equal(cache.get('oversized'), undefined)
  assert.equal(cache.get('c').text, '新内容')
})

test('graph conversion merges parallel edges, discards dangling edges and retains isolated tables', () => {
  const result = buildGraph(graph, false)
  assert.equal(result.nodes.length, 4)
  assert.equal(result.edges.length, 3)
  assert.equal(new Set(result.edges.map(e => e.id)).size, 3)
  assert.equal(result.nodes[0].data.fkCount, 1)
  assert.deepEqual([...result.adjacency.get('a')].sort(), ['b', 'c'])
})

for (const mode of ['LR', 'TB', 'CIRCLE', 'GRID']) {
  test(`${mode} produces finite, distinct positions for cycles and disconnected tables`, () => {
    const positions = calculateLayout({ mode, nodes: graph.nodes.map(n => ({ id: n.id, label: n.code })), edges: graph.edges })
    assert.deepEqual(positions.map(p => p.id).sort(), graph.nodes.map(n => n.id).sort())
    assert(positions.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)))
    assert.equal(new Set(positions.map(p => `${p.x},${p.y}`)).size, graph.nodes.length)
    assert.deepEqual(calculateLayout({ mode, nodes: [], edges: [] }), [])
  })
}

test('focus changes preserve unaffected node references, including nodes being dragged', () => {
  const { nodes, adjacency } = buildGraph(graph, false)
  const first = highlightNodes(nodes, 'a', adjacency.get('a'))
  assert.equal(first[1], nodes[1])
  assert.equal(highlightNodes(first, 'a', adjacency.get('a')), first)
  const next = highlightNodes(first, 'b', adjacency.get('b'))
  assert.equal(next[2], first[2])
  assert.equal(next[3], first[3])
  const dragged = next.map(n => n.id === 'b' ? { ...n, position: { x: 123, y: 456 } } : n)
  assert.equal(highlightNodes(dragged, 'b', adjacency.get('b')), dragged)
  assert(highlightNodes(next, null, new Set()).every(n => !n.data.highlighted && !n.data.dimmed))
})

test('large graph highlighting has no animation and reuses unchanged edges', () => {
  const { edges, adjacency } = buildGraph(graph, true)
  const first = highlightEdges(edges, 'a', adjacency.get('a'), true)
  assert(first.every(e => !e.animated))
  assert.equal(highlightEdges(first, 'a', adjacency.get('a'), true), first)
  const next = highlightEdges(first, 'b', adjacency.get('b'), true)
  assert.equal(first[0], next[0])
})

test('one-hop view includes both FK directions without pulling in distant tables', () => {
  const input = { ...graph, edges: [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }] }
  assert.deepEqual(neighborhood(input, 'a').nodes.map(n => n.id), ['a', 'b'])
  assert.deepEqual(neighborhood(input, 'c').nodes.map(n => n.id), ['b', 'c'])
  assert.deepEqual(neighborhood(input, 'isolated').nodes.map(n => n.id), ['isolated'])
  assert.equal(neighborhood(input, 'a'), neighborhood(input, 'a'))
  assert.notEqual(neighborhood({ ...input }, 'a'), neighborhood(input, 'a'))
})

test('grid layout handles 5,000 tables without dropping or overlapping positions', () => {
  const nodes = Array.from({ length: 5000 }, (_, i) => ({ id: String(i), label: `table_${i}` }))
  const positions = calculateLayout({ mode: 'GRID', nodes, edges: [] })
  assert.equal(positions.length, nodes.length)
  assert.equal(new Set(positions.map(p => `${p.x},${p.y}`)).size, nodes.length)
})

// Intentionally unordered; identically named packages must still have independent scopes.
const modules = [
  { id: 'child', name: '公共', parent_id: 'orders', path: '订单 / 公共', table_count: 1 },
  { id: 'users', name: '公共', parent_id: null, path: '公共', table_count: 2 },
  { id: 'orders', name: '订单', parent_id: null, path: '订单', table_count: 2 },
  { id: 'empty', name: '空模块', parent_id: 'orders', path: '订单 / 空模块', table_count: 0 },
]
const moduleGraph = {
  nodes: [
    { id: 'root', module_id: null },
    { id: 'order', module_id: 'orders' },
    { id: 'item', module_id: 'child' },
    { id: 'user', module_id: 'users' },
    { id: 'role', module_id: 'users' },
  ],
  edges: [
    { id: 'item-order', source: 'item', target: 'order' },
    { id: 'order-user', source: 'order', target: 'user' },
    { id: 'user-role', source: 'user', target: 'role' },
  ],
}

test('module scopes include descendants, distinguish same names and preserve root and empty scopes', () => {
  assert.deepEqual([...descendantModuleIds(modules, 'orders')].sort(), ['child', 'empty', 'orders'])
  assert.equal(tablesInModule(moduleGraph.nodes, modules, null), moduleGraph.nodes)
  assert.deepEqual(tablesInModule(moduleGraph.nodes, modules, '').map(n => n.id), ['root'])
  assert.deepEqual(tablesInModule(moduleGraph.nodes, modules, 'orders').map(n => n.id), ['order', 'item'])
  assert.deepEqual(tablesInModule(moduleGraph.nodes, modules, 'child').map(n => n.id), ['item'])
  assert.deepEqual(tablesInModule(moduleGraph.nodes, modules, 'empty'), [])
  assert.deepEqual(tablesInModule([{ id: 'legacy' }], [], ''), [{ id: 'legacy' }])
})

test('cross-module graph includes direct context only and never mutates the full graph', () => {
  const snapshot = JSON.stringify(moduleGraph)
  assert.equal(graphInModule(moduleGraph, modules, null, false), moduleGraph)
  const local = graphInModule(moduleGraph, modules, 'orders', false)
  assert.deepEqual(local.nodes.map(n => n.id), ['order', 'item'])
  assert.deepEqual(local.edges.map(e => e.id), ['item-order'])
  const context = graphInModule(moduleGraph, modules, 'orders', true)
  assert.deepEqual(context.nodes.map(n => [n.id, !!n.external]), [['order', false], ['item', false], ['user', true]])
  assert.deepEqual(context.edges.map(e => e.id), ['item-order', 'order-user'])
  assert.equal(context.nodes[0], moduleGraph.nodes[1])
  assert.equal(graphInModule(moduleGraph, modules, 'orders', true), context)
  assert.notEqual(graphInModule({ ...moduleGraph }, modules, 'orders', true), context)
  assert.equal(JSON.stringify(moduleGraph), snapshot)
  assert.deepEqual(neighborhood(context, 'order').nodes.map(n => n.id), ['order', 'item', 'user'])
  assert.deepEqual(graphInModule(moduleGraph, modules, 'empty', true), { nodes: [], edges: [] })
  assert.deepEqual(graphInModule(moduleGraph, modules, '', false).nodes.map(n => n.id), ['root'])
})

test('module tree preserves hierarchy and keeps reserved entries distinct from package IDs', () => {
  const tree = moduleTree([...modules, { id: 'root', name: '根目录表', parent_id: null, path: '根目录表', table_count: 0 }], 5, 1)
  assert.equal(tree[0].value, null)
  assert.equal(tree[1].value, '')
  const order = tree.find(n => n.value === 'orders')
  assert.deepEqual(order.children.map(n => n.value), ['child', 'empty'])
  assert.equal(order.count, 2)
  assert.equal(tree.find(n => n.value === 'root').key, 'module:root')
  assert.deepEqual(moduleTree([], 1, 1).map(n => n.count), [1, 1])
})
