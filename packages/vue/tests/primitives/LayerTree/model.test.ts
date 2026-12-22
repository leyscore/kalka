import { describe, expect, test } from 'bun:test'

import { SceneGraph, withIcon } from '@kalka/scene-graph'
import { buildLayerTreeModel, createLayerTreeIndex, patchLayerNode } from '@kalka/vue'

describe('layer tree model', () => {
  test('marks icon frames, so rows can show them as icons', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const frame = graph.createNode('FRAME', pageId, { name: 'Frame' })
    const icon = graph.createNode('FRAME', pageId, { name: 'cat' })
    graph.updateNode(icon.id, { pluginData: withIcon(icon, { name: 'mdi:cat' }) })

    const model = buildLayerTreeModel(graph, pageId)
    expect(model.byId.get(icon.id)?.icon).toBe(true)
    expect(model.byId.get(frame.id)?.icon).toBe(false)

    const row = model.byId.get(frame.id)
    if (!row) throw new Error('Expected the frame in the model')
    graph.updateNode(frame.id, { pluginData: withIcon(frame, { name: 'mdi:home' }) })
    expect(patchLayerNode(row, frame)).toBe(true)
    expect(row.icon).toBe(true)
  })

  test('lists again only the top-level layers an edit touched', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const first = graph.createNode('FRAME', pageId, { name: 'First' })
    const second = graph.createNode('FRAME', pageId, { name: 'Second' })
    const title = graph.createNode('TEXT', first.id, { name: 'Title' })
    const index = createLayerTreeIndex(graph, pageId)
    const [secondRow, firstRow] = index.items()
    expect(firstRow.children?.map((row) => row.id)).toEqual([title.id])

    const label = graph.createNode('TEXT', second.id, { name: 'Label' })
    index.touch(label.parentId)
    const [secondAgain, firstAgain] = index.items()
    expect(firstAgain).toBe(firstRow)
    expect(secondAgain).not.toBe(secondRow)
    expect(secondAgain.children?.map((row) => row.id)).toEqual([label.id])
    expect(index.byId.get(label.id)?.name).toBe('Label')
  })

  test('follows a layer moved between top-level layers, and drops a removed one', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const first = graph.createNode('FRAME', pageId, { name: 'First' })
    const second = graph.createNode('FRAME', pageId, { name: 'Second' })
    const title = graph.createNode('TEXT', first.id, { name: 'Title' })
    const index = createLayerTreeIndex(graph, pageId)
    index.items()

    graph.reparentNode(title.id, second.id)
    for (const id of [title.id, first.id, second.id]) index.touch(id)
    const [secondRow, firstRow] = index.items()
    expect(firstRow.children ?? []).toEqual([])
    expect(secondRow.children?.map((row) => row.id)).toEqual([title.id])
    expect(index.byId.has(title.id)).toBe(true)

    graph.deleteNode(second.id)
    expect(index.items().map((row) => row.id)).toEqual([first.id])
    expect(index.byId.has(title.id)).toBe(false)
    expect(index.byId.has(second.id)).toBe(false)

    const third = graph.createNode('FRAME', pageId, { name: 'Third' })
    expect(index.items().map((row) => row.id)).toEqual([third.id, first.id])
  })

  test('lists the layers in another only once they are read', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const frame = graph.createNode('FRAME', pageId, { name: 'Frame' })
    const group = graph.createNode('FRAME', frame.id, { name: 'Group' })
    const title = graph.createNode('TEXT', group.id, { name: 'Title' })
    const hidden = graph.createNode('TEXT', frame.id, { internalOnly: true })
    const index = createLayerTreeIndex(graph, pageId)
    const [row] = index.items()
    expect([...index.byId.keys()]).toEqual([frame.id])
    expect(index.holds(title.id)).toBe(true)
    expect(index.holds(hidden.id)).toBe(false)
    expect(index.holds(pageId)).toBe(false)

    expect(row.children?.map((child) => child.id)).toEqual([group.id])
    expect(row.children).toBe(row.children)
    expect([...index.byId.keys()]).toEqual([frame.id, group.id])

    // A row kept after its artboard was listed again stays out of the index.
    const oldGroup = row.children?.[0]
    index.touch(title.id)
    index.items()
    expect(oldGroup?.children?.map((child) => child.id)).toEqual([title.id])
    expect(index.byId.has(title.id)).toBe(false)
  })
})
