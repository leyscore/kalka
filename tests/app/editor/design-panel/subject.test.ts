import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import {
  designPanelSubject,
  layerTraits,
  takeLayoutGuides
} from '@/app/editor/design-panel/subject'

function page() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  return { graph, pageId }
}

describe('what the Design panel is about', () => {
  test('the Frame tool shows its sizes whatever is selected', () => {
    for (const selected of [0, 1, 3]) {
      expect(designPanelSubject('FRAME', selected, selected === 1)).toBe('presets')
    }
  })

  test('the selection decides otherwise', () => {
    expect(designPanelSubject('SELECT', 2, true)).toBe('layers')
    expect(designPanelSubject('SELECT', 1, true)).toBe('layer')
    expect(designPanelSubject('SELECT', 0, false)).toBe('page')
  })

  test('a selected layer that no longer exists leaves the page', () => {
    expect(designPanelSubject('SELECT', 1, false)).toBe('page')
  })
})

describe('what a selected layer is', () => {
  test('only a frame at the top of a page is a screen', () => {
    const { graph, pageId } = page()
    const screen = graph.createNode('FRAME', pageId)
    const nested = graph.createNode('FRAME', screen.id)
    expect(layerTraits(graph, screen)).toMatchObject({ screen: true, sizable: true })
    expect(layerTraits(graph, nested)).toMatchObject({ screen: false, sizable: true })
    expect(layerTraits(graph, graph.createNode('RECTANGLE', pageId))).toMatchObject({
      screen: false,
      sizable: false,
      convertible: false
    })
  })

  test('a variant shares the usage of its set', () => {
    const { graph, pageId } = page()
    const set = graph.createNode('COMPONENT_SET', pageId)
    const variant = graph.createNode('COMPONENT', set.id)
    const alone = graph.createNode('COMPONENT', pageId)
    expect(layerTraits(graph, variant)).toMatchObject({ usageId: set.id, variants: true })
    expect(layerTraits(graph, set)).toMatchObject({ usageId: set.id, variants: true })
    expect(layerTraits(graph, alone)).toMatchObject({
      usageId: alone.id,
      variants: false,
      main: true
    })
  })

  test('containers can become another kind of container', () => {
    const { graph, pageId } = page()
    const convertible = (['FRAME', 'GROUP', 'SECTION', 'TEXT', 'INSTANCE'] as const).filter(
      (type) => layerTraits(graph, graph.createNode(type, pageId)).convertible
    )
    expect(convertible).toEqual(['FRAME', 'GROUP', 'SECTION'])
  })
})

test('layout guides need every selected layer to be a frame', () => {
  expect(takeLayoutGuides([])).toBe(false)
  expect(takeLayoutGuides([{ type: 'FRAME' }, { type: 'INSTANCE' }])).toBe(true)
  expect(takeLayoutGuides([{ type: 'FRAME' }, { type: 'TEXT' }])).toBe(false)
})
