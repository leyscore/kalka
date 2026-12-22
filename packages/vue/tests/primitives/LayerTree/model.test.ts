import { expect, test } from 'bun:test'

import { SceneGraph, withIcon, type SceneNode } from '@kalka/scene-graph'
import { buildLayerTreeModel, createLayerTreeIndex, patchLayerNode } from '@kalka/vue'
import type { LayerNode } from '@kalka/vue'

/** A page with layers named in one line each, listed as the panel lists them: front to back. */
function layersPanel() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  return {
    graph,
    page,
    frame: (name: string, parentId = page) => graph.createNode('FRAME', parentId, { name }),
    text: (name: string, parentId: string) => graph.createNode('TEXT', parentId, { name }),
    asIcon(layer: SceneNode, name: string) {
      graph.updateNode(layer.id, { pluginData: withIcon(layer, { name }) })
    }
  }
}

const names = (rows: readonly LayerNode[] | undefined) => (rows ?? []).map(({ name }) => name)

test('a frame that holds an icon is told apart, also when it becomes one later', () => {
  const { graph, page, frame, asIcon } = layersPanel()
  const card = frame('Card')
  const cat = frame('cat')
  asIcon(cat, 'mdi:cat')
  const { byId } = buildLayerTreeModel(graph, page)
  const row = byId.get(card.id)
  expect(byId.get(cat.id)?.icon).toBe(true)
  expect(row?.icon).toBe(false)

  asIcon(card, 'mdi:home')
  expect(row && patchLayerNode(row, card)).toBe(true)
  expect(row?.icon).toBe(true)
})

test('an edit lists again only the artboard it was made in', () => {
  const { graph, page, frame, text } = layersPanel()
  const [home, about] = [frame('Home'), frame('About')]
  text('Title', home.id)
  const index = createLayerTreeIndex(graph, page)
  const [aboutBefore, homeBefore] = index.items()
  expect(names(homeBefore.children)).toEqual(['Title'])

  const team = text('Team', about.id)
  index.touch(team.parentId)
  const [aboutAfter, homeAfter] = index.items()
  expect(homeAfter).toBe(homeBefore)
  expect(aboutAfter).not.toBe(aboutBefore)
  expect(names(aboutAfter.children)).toEqual(['Team'])
  expect(index.byId.get(team.id)?.name).toBe('Team')
})

test('a layer moved to another artboard is listed there, and goes away with it', () => {
  const { graph, page, frame, text } = layersPanel()
  const [home, about] = [frame('Home'), frame('About')]
  const title = text('Title', home.id)
  const index = createLayerTreeIndex(graph, page)
  index.items()

  graph.reparentNode(title.id, about.id)
  for (const { id } of [title, home, about]) index.touch(id)
  expect(index.items().map(({ children }) => names(children))).toEqual([['Title'], []])
  expect(index.byId.has(title.id)).toBe(true)

  graph.deleteNode(about.id)
  expect(names(index.items())).toEqual(['Home'])
  expect([title, about].filter(({ id }) => index.byId.has(id))).toEqual([])

  frame('Contact')
  expect(names(index.items())).toEqual(['Contact', 'Home'])
})

test('what is inside a layer is listed only once it is read', () => {
  const { graph, page, frame, text } = layersPanel()
  const home = frame('Home')
  const header = frame('Header', home.id)
  const title = text('Title', header.id)
  const internal = graph.createNode('TEXT', home.id, { internalOnly: true })
  const index = createLayerTreeIndex(graph, page)
  const [homeRow] = index.items()
  expect([...index.byId.keys()]).toEqual([home.id])
  // It knows of layers that are not listed yet, but not of internal ones nor of the page.
  expect([title.id, internal.id, page].map((id) => index.holds(id))).toEqual([true, false, false])

  const inside = homeRow.children
  expect(names(inside)).toEqual(['Header'])
  expect(homeRow.children).toBe(inside)
  expect([...index.byId.keys()]).toEqual([home.id, header.id])

  // A row kept from before its artboard was listed again stays out of the index.
  index.touch(title.id)
  index.items()
  expect(names(inside?.at(0)?.children)).toEqual(['Title'])
  expect(index.byId.has(title.id)).toBe(false)
})
