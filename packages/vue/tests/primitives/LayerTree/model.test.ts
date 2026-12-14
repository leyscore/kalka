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
})
