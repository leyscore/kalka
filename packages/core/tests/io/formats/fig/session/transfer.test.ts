import { expect, test } from 'bun:test'

import { readFixtureArrayBuffer } from '#core-tests/helpers/fig/fixtures'

import {
  createNodeReader,
  deserializeSceneGraph,
  serializeSceneGraph
} from '#core/kiwi/fig/parse/transfer'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

test('a graph crosses from the worker with every layer as it was', () => {
  const opened = openReaderSession(readFixtureArrayBuffer('gold-preview.fig'), 'first-page')
  const graph = opened.graph
  // A layer from an older reader lacks a field a new layer has.
  const [first] = graph.getAllNodes()
  Reflect.deleteProperty(first, 'guides')

  const sent = structuredClone(serializeSceneGraph(graph))
  const received = deserializeSceneGraph(sent)

  expect(received.nodeCount).toBe(graph.nodeCount)
  for (const [id, node] of graph.nodeEntries()) {
    const copy = received.getNode(id)
    expect(copy).toEqual(id === first.id ? { ...node, guides: [] } : node)
  }
  // Layers own their lists and records, as new layers do, so writing into one changes no other.
  const [a, b] = [...received.getAllNodes()].filter((node) => node.type === 'FRAME')
  for (const key of Object.keys(a) as (keyof typeof a)[]) {
    if (typeof a[key] === 'object' && a[key] !== null) expect(a[key]).not.toBe(b[key])
  }
  // Only the fields that differ from a new layer's cross over.
  const fields = sent.nodes.map(([, part]) => Object.keys(part).length)
  const average = fields.reduce((sum, count) => sum + count, 0) / fields.length
  expect(average).toBeLessThan(Object.keys(first).length / 2)
})

test('layers sent in parts ahead of the graph make the graph sent whole', () => {
  const graph = openReaderSession(readFixtureArrayBuffer('gold-preview.fig'), 'first-page').graph
  const sent = structuredClone(serializeSceneGraph(graph))
  const whole = deserializeSceneGraph(structuredClone(sent))

  const layers = createNodeReader()
  for (let start = 0; start < sent.nodes.length; start += 7)
    layers.read(sent.nodes.slice(start, start + 7))
  const parts = deserializeSceneGraph({ ...sent, nodes: [] }, layers)

  expect([...parts.nodeIds()]).toEqual([...whole.nodeIds()])
  for (const [id, node] of whole.nodeEntries()) expect(parts.getNode(id)).toEqual(node)
})
