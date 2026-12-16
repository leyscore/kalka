import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { touchedTopLayers } from '@/app/automation/execution/touched'

describe('touched top-level layers', () => {
  test('gives the artboards that hold what a call added or changed, and no other', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const first = graph.createNode('FRAME', pageId, { name: 'First' })
    const title = graph.createNode('TEXT', first.id, { name: 'Title' })
    graph.createNode('FRAME', pageId, { name: 'Untouched' })

    const touched = touchedTopLayers(graph)
    graph.updateNode(title.id, { name: 'Renamed' })
    const screen = graph.createNode('FRAME', pageId, { name: 'Screen' })
    graph.createNode('TEXT', screen.id, { name: 'Heading' })

    expect(touched.stop().sort()).toEqual([first.id, screen.id].sort())
  })

  test('gives nothing for a call that changed no layer, and stops following once read', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const touched = touchedTopLayers(graph)
    expect(touched.stop()).toEqual([])
    graph.createNode('FRAME', pageId, { name: 'Later' })
    expect(touched.stop()).toEqual([])
  })
})
