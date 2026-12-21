import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import {
  namedOptions,
  pageScreens,
  scrollTargets,
  variantsAround,
  videoLayers
} from '@/app/prototype/targets'

function emptyPage() {
  const graph = new SceneGraph()
  return { graph, pageId: graph.getPages()[0].id }
}

test('layers that share a name are numbered, whatever the name', () => {
  const { graph, pageId } = emptyPage()
  for (const name of ['Home', 'constructor', 'Home']) graph.createNode('FRAME', pageId, { name })

  const labels = namedOptions(pageScreens(graph, pageId)).map(({ label }) => label)
  expect(labels).toEqual(['Home (1)', 'constructor', 'Home (2)'])
})

test('scrolling reaches the layers of the screen around a layer, parents first', () => {
  const { graph, pageId } = emptyPage()
  const screen = graph.createNode('FRAME', pageId)
  const list = graph.createNode('FRAME', screen.id)
  const row = graph.createNode('TEXT', list.id)
  const footer = graph.createNode('TEXT', screen.id)
  graph.createNode('TEXT', graph.createNode('FRAME', pageId).id)

  const reached = scrollTargets(graph, pageId, row.id).map(({ id }) => id)
  expect(reached).toEqual([list.id, row.id, footer.id])
})

test('a long screen offers a bounded list to scroll to', () => {
  const { graph, pageId } = emptyPage()
  const screen = graph.createNode('FRAME', pageId)
  for (let index = 0; index < 250; index++) graph.createNode('RECTANGLE', screen.id)

  expect(scrollTargets(graph, pageId, screen.id)).toHaveLength(200)
})

test('a layer in an instance can change the instance to the variants of its set', () => {
  const { graph, pageId } = emptyPage()
  const set = graph.createNode('COMPONENT_SET', pageId)
  const off = graph.createNode('COMPONENT', set.id)
  const on = graph.createNode('COMPONENT', set.id)
  graph.createNode('TEXT', off.id)
  const screen = graph.createNode('FRAME', pageId)
  const instance = graph.createInstance(off.id, screen.id)
  if (!instance) throw new Error('No instance')
  const [label] = graph.getChildren(instance.id)

  expect(variantsAround(graph, label.id).map(({ id }) => id)).toEqual([off.id, on.id])
  expect(variantsAround(graph, screen.id)).toEqual([])
})

test("only the page's own videos are offered", () => {
  const { graph, pageId } = emptyPage()
  const fills = [
    { type: 'VIDEO' as const, color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }
  ]
  const clip = graph.createNode('RECTANGLE', pageId, { fills })
  graph.createNode('RECTANGLE', graph.addPage('Other').id, { fills })

  expect(videoLayers(graph, pageId).map(({ id }) => id)).toEqual([clip.id])
})
