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
