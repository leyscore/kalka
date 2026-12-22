import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { applyFontPolicy, drawnLayers, FONT_POLICIES } from '#cli/commands/export/font-policy'

function graphWithMissingFont(): { graph: SceneGraph; pageId: string } {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  graph.createNode('TEXT', page.id, {
    text: 'Hello',
    fontFamily: 'Definitely Missing Font',
    fontWeight: 400
  })
  return { graph, pageId: page.id }
}

test('font policy roots match node, page, and document export scopes', () => {
  const graph = new SceneGraph()
  const pages = [graph.getPages()[0].id, graph.addPage('Second').id]
  expect(drawnLayers(graph, { scope: 'node', nodeId: 'layer' })).toEqual(['layer'])
  expect(drawnLayers(graph, { scope: 'page', pageId: pages[1] })).toEqual([pages[1]])
  expect(drawnLayers(graph, { scope: 'document' })).toEqual(pages)
})

test('font policy values stay bounded', () => {
  expect([...FONT_POLICIES].sort()).toEqual(['allow', 'strict', 'warn'])
})

test('allow policy skips font preparation', async () => {
  const { graph, pageId } = graphWithMissingFont()
  await expect(
    applyFontPolicy('allow', { graph, target: { scope: 'page', pageId }, format: 'PNG' })
  ).resolves.toBeUndefined()
})
