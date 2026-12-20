import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { rect } from './helpers'

function graphWithTwoRects() {
  const graph = new SceneGraph()
  const a = rect(graph, 'A')
  const b = rect(graph, 'B')
  return { graph, a, b }
}

describe('node access', () => {
  test('hasNode and nodeCount follow creation and deletion', () => {
    const { graph, a, b } = graphWithTwoRects()
    // Document root, Page 1, A, B
    expect(graph.nodeCount).toBe(4)
    expect(graph.hasNode(a)).toBe(true)
    graph.deleteNode(b)
    expect(graph.hasNode(b)).toBe(false)
    expect(graph.nodeCount).toBe(3)
  })

  test('nodeIds and nodeEntries list nodes in insertion order', () => {
    const { graph, a, b } = graphWithTwoRects()
    const ids = [...graph.nodeIds()]
    expect(ids.slice(-2)).toEqual([a, b])
    expect([...graph.nodeEntries()].map(([id, node]) => [id, node.id])).toEqual(
      ids.map((id) => [id, id])
    )
  })

  test('forEachNode visits every node and stops when the callback returns false', () => {
    const { graph, a } = graphWithTwoRects()
    const visited: string[] = []
    graph.forEachNode((node, id) => {
      expect(node.id).toBe(id)
      visited.push(id)
    })
    expect(visited).toEqual([...graph.nodeIds()])

    const untilA: string[] = []
    graph.forEachNode((_, id) => {
      untilA.push(id)
      return id !== a
    })
    expect(untilA.at(-1)).toBe(a)
    expect(untilA).toHaveLength(visited.indexOf(a) + 1)
  })

  test('copyNodeMap shares node objects but not the map', () => {
    const { graph, a, b } = graphWithTwoRects()
    const copy = graph.copyNodeMap()
    expect(copy.get(a)).toBe(graph.getNode(a))
    graph.deleteNode(b)
    expect(copy.has(b)).toBe(true)
  })

  test('raw writes store and drop nodes without events', () => {
    const { graph, a } = graphWithTwoRects()
    const node = graph.getNode(a)
    if (!node) throw new Error('missing node')
    const events: string[] = []
    graph.emitter.on('node:created', (created) => events.push(created.id))
    graph.emitter.on('node:deleted', (id) => events.push(id))

    expect(graph.deleteNodeRaw(a)).toBe(true)
    expect(graph.hasNode(a)).toBe(false)
    expect(graph.deleteNodeRaw(a)).toBe(false)
    graph.setNodeRaw(node)
    expect(graph.getNode(a)).toBe(node)
    expect(events).toEqual([])
  })

  test('replaceNodes swaps the whole node set', () => {
    const { graph, a } = graphWithTwoRects()
    const saved = graph.copyNodeMap()
    graph.deleteNode(a)
    graph.replaceNodes(saved)
    expect(graph.hasNode(a)).toBe(true)
    expect(graph.nodeCount).toBe(saved.size)
  })
})
