import { describe, expect, test } from 'bun:test'

import { box, stage } from '../helpers/stage'

const twoBoxes = () => stage(box('A'), box('B'))

test('the layers of a document are counted and listed in the order they were made', () => {
  const { graph, page, id } = twoBoxes()
  const [a, b] = [id('A'), id('B')]
  const all = [graph.rootId, page, a, b]
  expect([...graph.nodeIds()]).toEqual(all)
  expect([...graph.nodeEntries()].map(([key, node]) => [key, node.id])).toEqual(
    all.map((each) => [each, each])
  )
  expect(graph.nodeCount).toBe(4)

  graph.deleteNode(b)
  expect([a, b].map((each) => graph.hasNode(each))).toEqual([true, false])
  expect(graph.nodeCount).toBe(3)
})

test('a visit goes through them all, unless it is ended', () => {
  const { graph, page, id } = twoBoxes()
  const visit = (last?: string) => {
    const visited: string[] = []
    graph.forEachNode((node, key) => {
      expect(node.id).toBe(key)
      visited.push(key)
      return key !== last
    })
    return visited
  }
  expect(visit()).toEqual([...graph.nodeIds()])
  expect(visit(id('A'))).toEqual([graph.rootId, page, id('A')])
})

describe('the layers as a whole', () => {
  test('are copied as the same objects, and can be put back', () => {
    const { graph, layer } = twoBoxes()
    const a = layer('A')
    const saved = graph.copyNodeMap()
    expect(saved.get(a.id)).toBe(a)

    graph.deleteNode(a.id)
    expect(saved.has(a.id)).toBe(true)
    graph.replaceNodes(saved)
    expect(graph.hasNode(a.id)).toBe(true)
    expect(graph.nodeCount).toBe(saved.size)
  })

  test('can lose one and get it back without anyone being told', () => {
    const { graph, layer } = twoBoxes()
    const a = layer('A')
    const told: string[] = []
    graph.onNodeEvents({
      created: ({ id }) => told.push(id),
      deleted: (id) => told.push(id)
    })

    expect(graph.deleteNodeRaw(a.id)).toBe(true)
    expect(graph.hasNode(a.id)).toBe(false)
    expect(graph.deleteNodeRaw(a.id)).toBe(false)
    graph.setNodeRaw(a)
    expect(graph.getNode(a.id)).toBe(a)
    expect(told).toEqual([])
  })
})
