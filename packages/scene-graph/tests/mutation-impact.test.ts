import { describe, expect, test } from 'bun:test'

import { collectSceneMutation, mutationLayoutScopeIds, type SceneGraph } from '@kalka/scene-graph'

import { at, box, frame, stage } from './helpers/stage'

const twoFrames = () => stage(frame('Left', {}, frame('Child', {}, box('Leaf'))), frame('Right'))

describe('what an operation did to the document', () => {
  test('has the layers it made and changed, with the parents they are in', async () => {
    const { graph, page } = stage()
    const { result: made, impact } = await collectSceneMutation(graph, () => {
      const { id } = graph.createNode('FRAME', page)
      graph.updateNode(id, { width: 240 })
      return id
    })
    expect([...impact.createdNodeIds]).toEqual([made])
    expect([...impact.changedNodeIds]).toContain(made)
    expect([...impact.currentParentIds]).toContain(page)
    expect([...mutationLayoutScopeIds(impact)]).toContain(made)
  })

  test('has the parent of a layer it deleted', async () => {
    const { graph, id } = twoFrames()
    const [left, child] = [id('Left'), id('Child')]
    const { impact } = await collectSceneMutation(graph, () => graph.deleteNode(child))
    expect([...impact.deletedNodeIds]).toContain(child)
    expect([...impact.previousParentIds]).toContain(left)
  })

  const moves: [string, (graph: SceneGraph, child: string, parent: string) => void][] = [
    ['reparentNode', (graph, child, parent) => graph.reparentNode(child, parent)],
    ['reorderChild', (graph, child, parent) => graph.reorderChild(child, parent, 0)],
    ['insertChildAt', (graph, child, parent) => graph.insertChildAt(child, parent, 0)]
  ]
  test.each(moves)('has both parents of a layer that %s moved', async (_, move) => {
    const { graph, id, inside } = twoFrames()
    const [left, right, child] = ['Left', 'Right', 'Child'].map(id)
    const { impact } = await collectSceneMutation(graph, () => move(graph, child, right))

    expect([...impact.previousParentIds]).toContain(left)
    expect([...impact.currentParentIds]).toContain(right)
    expect([inside(left), inside(right)]).toEqual([[], ['Child']])
    expect(graph.getNode(child)?.parentId).toBe(right)
  })

  test('is no longer collected once the operation failed', async () => {
    const { graph, page } = stage()
    const failed = collectSceneMutation(graph, () => Promise.reject(new Error('failed')))
    expect(await failed.catch((error: unknown) => error)).toEqual(new Error('failed'))

    graph.createNode('RECTANGLE', page, at(0, 0))
    const { impact } = await collectSceneMutation(graph, () => undefined)
    expect(impact.changedNodeIds.size).toBe(0)
  })
})

test('a layer is not put in a missing one, in itself, or in what it holds', () => {
  const { graph, page, id, inside } = twoFrames()
  const [left, child, leaf] = ['Left', 'Child', 'Leaf'].map(id)
  graph.insertChildAt(child, 'missing', 0)
  graph.insertChildAt(left, left, 0)
  graph.insertChildAt(left, child, 0)
  graph.insertChildAt(left, leaf, 0)

  expect([page, left, child, leaf].map(inside)).toEqual([
    ['Left', 'Right'],
    ['Child'],
    ['Leaf'],
    []
  ])
  expect([left, child, leaf].map((each) => graph.getNode(each)?.parentId)).toEqual([
    page,
    left,
    child
  ])
})
