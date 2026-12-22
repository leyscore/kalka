import { describe, expect, test } from 'bun:test'

import {
  fitEnclosingGroups,
  redoGroupFit,
  SceneGraph,
  undoGroupFit,
  type NodeType,
  type SceneNode
} from '@kalka/scene-graph'

function setup() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const add = (type: NodeType, parent: SceneNode, fields: Partial<SceneNode> = {}) =>
    graph.createNode(type, parent.id, { x: 0, y: 0, width: 10, height: 10, ...fields })
  const box = ({ id }: SceneNode) => {
    const node = graph.getNode(id)
    return node && [node.x, node.y, node.width, node.height]
  }
  return { graph, page, add, box }
}

describe('fitting groups to their layers', () => {
  test('goes from the inner group out, and leaves the layers in place', () => {
    const { graph, page, add, box } = setup()
    const outer = add('GROUP', page, { x: 100, y: 100 })
    const inner = add('GROUP', outer)
    const layer = add('RECTANGLE', inner, { x: 5, y: -3, width: 40, height: 20 })
    const before = graph.getAbsolutePosition(layer.id)

    const fit = fitEnclosingGroups(graph, [inner.id])
    expect(box(outer)).toEqual([105, 97, 40, 20])
    expect(box(inner)).toEqual([0, 0, 40, 20])
    expect(graph.getAbsolutePosition(layer.id)).toEqual(before)
    expect([...(fit?.after.keys() ?? [])]).toEqual([inner.id, layer.id, outer.id])
    expect(fitEnclosingGroups(graph, [inner.id])).toBeNull()
  })

  test('can be undone and done again', () => {
    const { graph, page, add, box } = setup()
    const group = add('GROUP', page, { x: 100, y: 100 })
    const layer = add('RECTANGLE', group, { x: 5, y: 5 })
    const fit = fitEnclosingGroups(graph, [group.id])
    if (!fit) throw new Error('The group should have moved')
    undoGroupFit(graph, fit)
    expect([box(group), box(layer)]).toEqual([
      [100, 100, 10, 10],
      [5, 5, 10, 10]
    ])
    redoGroupFit(graph, fit)
    expect([box(group), box(layer)]).toEqual([
      [105, 105, 10, 10],
      [0, 0, 10, 10]
    ])
  })

  test('removes empty groups with the ones they leave empty, and brings them back in place', () => {
    const { graph, page, add } = setup()
    const outer = add('GROUP', page)
    const top = add('RECTANGLE', page)
    const inner = add('GROUP', outer)
    const fit = fitEnclosingGroups(graph, [inner.id])
    expect(graph.getNode(page.id)?.childIds).toEqual([top.id])
    if (!fit) throw new Error('The groups should be gone')
    undoGroupFit(graph, fit)
    expect(graph.getNode(page.id)?.childIds).toEqual([outer.id, top.id])
    expect(graph.getNode(outer.id)?.childIds).toEqual([inner.id])
    redoGroupFit(graph, fit)
    expect(graph.getNode(outer.id)).toBeUndefined()
  })

  test('leaves a turned or mirrored group, an empty boolean and a frame alone', () => {
    const { graph, page, add } = setup()
    const parents = [
      add('GROUP', page, { rotation: 10 }),
      add('GROUP', page, { flipX: true }),
      add('FRAME', page)
    ]
    for (const parent of parents) add('RECTANGLE', parent, { x: 50 })
    const empty = add('BOOLEAN_OPERATION', page)
    const ids = [...parents, empty].map(({ id }) => id)
    expect(fitEnclosingGroups(graph, ids)).toBeNull()
  })

  test('gives a boolean the box of what it draws, or of its operands when unknown', () => {
    const { graph, page, add, box } = setup()
    const boolean = add('BOOLEAN_OPERATION', page)
    add('RECTANGLE', boolean, { width: 60 })
    const drawn = { x: 20, y: 0, width: 30, height: 10 }
    fitEnclosingGroups(graph, [boolean.id], { booleanBounds: () => drawn })
    expect(box(boolean)).toEqual([20, 0, 30, 10])
    fitEnclosingGroups(graph, [boolean.id], { booleanBounds: () => null })
    expect(box(boolean)).toEqual([0, 0, 60, 10])
  })

  // As Figma 126 measured the same layers: 150 by 150 at the origin.
  test('counts only the layers under a mask and the masks', () => {
    const { graph, page, add, box } = setup()
    const group = add('GROUP', page, { width: 1, height: 1 })
    add('RECTANGLE', group, { width: 20, height: 20 })
    add('ELLIPSE', group, { x: 100, y: 100, width: 50, height: 50, isMask: true })
    const masked = add('RECTANGLE', group, { x: 50, y: 50, width: 200, height: 200 })
    fitEnclosingGroups(graph, [group.id])
    expect(box(group)).toEqual([0, 0, 150, 150])
    graph.updateNode(masked.id, { x: 300, y: 300 })
    expect(fitEnclosingGroups(graph, [group.id])).toBeNull()
  })
})
