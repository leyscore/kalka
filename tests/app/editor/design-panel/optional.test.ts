import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { optionalSections } from '@/app/editor/design-panel/optional'
import { layerTraits } from '@/app/editor/design-panel/subject'

function page() {
  const graph = new SceneGraph()
  return { graph, pageId: graph.getPages()[0].id }
}

const sectionsOf = (graph: SceneGraph, layer: SceneNode, hasTweaks = false) =>
  optionalSections(graph, layer, layerTraits(graph, layer), hasTweaks)

describe('the sections a layer keeps in its menu', () => {
  test('a new frame is offered them and uses none', () => {
    const { graph, pageId } = page()
    const sections = sectionsOf(
      graph,
      graph.createNode('FRAME', pageId, { width: 160, height: 44 })
    )
    for (const id of ['presets', 'tweaks', 'shader', 'html', 'guides'] as const) {
      expect(sections[id]).toEqual({ offered: true, used: false })
    }
  })

  test('a text has no background to shade and holds no guides', () => {
    const { graph, pageId } = page()
    const { guides, html, shader } = sectionsOf(graph, graph.createNode('TEXT', pageId))
    expect([shader.offered, guides.offered, html.offered]).toEqual([false, false, true])
  })

  test('what the layer uses is known, so its section shows by itself', () => {
    const { graph, pageId } = page()
    const layer = graph.createNode('FRAME', pageId, { htmlTag: 'nav' })
    const { html, tweaks } = sectionsOf(graph, layer, true)
    expect([html.used, tweaks.used]).toEqual([true, true])
  })
})
