import { expect, test } from 'bun:test'

import { createNodeAction, prototypeFlowMap, SceneGraph } from '@kalka/scene-graph'

import { flowMapArrows, flowMapColumns } from '@/app/prototype/flow-map'

/** Home leads twice to Pricing, which leads back; nothing leads to Draft. */
function site() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const screen = (name: string) =>
    graph.createNode('FRAME', pageId, { name, width: 1440, height: 900 }).id
  const ids = { home: screen('Home'), draft: screen('Draft'), pricing: screen('Pricing') }
  const link = (from: string, to: string) =>
    graph.createNode('TEXT', from, {
      text: 'Go',
      reactions: [
        {
          trigger: { type: 'ON_CLICK', delay: 0, keyCodes: [] },
          actions: [createNodeAction(to, 'NAVIGATE')]
        }
      ]
    })
  graph.updateNode(ids.home, {
    prototypeStartingPoint: { name: 'Flow 1', description: '', position: '' }
  })
  link(ids.home, ids.pricing)
  link(ids.home, ids.pricing)
  link(ids.pricing, ids.home)
  return { ...ids, map: prototypeFlowMap(graph, pageId) }
}

test('columns go by clicks from the start, with unreached screens last', () => {
  const { map, home, pricing, draft } = site()

  const columns = flowMapColumns(map).map(({ depth, screens }) => [
    depth,
    ...screens.map(({ id }) => id)
  ])
  expect(columns).toEqual([
    [0, home],
    [1, pricing],
    [null, draft]
  ])
})

test('two ways to a screen draw one arrow, and ways back draw none', () => {
  const { map, home, pricing } = site()
  const anchors = new Map([
    [home, { left: 0, right: 200, y: 40 }],
    [pricing, { left: 260, right: 460, y: 40 }]
  ])

  const arrows = flowMapArrows(map.links, (id) => anchors.get(id) ?? null)
  expect(arrows).toEqual([
    { key: `${home}>${pricing}`, d: 'M 200 40 C 230 40, 230 40, 254 40', overlay: false }
  ])
  expect(flowMapArrows(map.links, () => null)).toEqual([])
})
