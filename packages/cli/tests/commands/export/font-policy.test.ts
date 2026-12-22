import { expect, setDefaultTimeout, test } from 'bun:test'

import { openTerminal } from '#cli-tests/helpers/terminal'

import { SceneGraph } from '@kalka/scene-graph'

import { drawnLayers, FONT_POLICIES } from '#cli/commands/export/font-policy'

setDefaultTimeout(60_000)

const kalka = openTerminal()

test('the fonts looked at are those of the layer, the page or the document', () => {
  const graph = new SceneGraph()
  const pages = [graph.getPages()[0].id, graph.addPage('Second').id]
  expect(drawnLayers(graph, { scope: 'node', nodeId: 'layer' })).toEqual(['layer'])
  expect(drawnLayers(graph, { scope: 'page', pageId: pages[1] })).toEqual([pages[1]])
  expect(drawnLayers(graph, { scope: 'document' })).toEqual(pages)
})

test('a missing font is refused, mentioned or left alone', async () => {
  const file = await kalka.document('text.fig', (graph, page) => {
    graph.createNode('TEXT', page, { text: 'Hello', fontFamily: 'Definitely Missing Font' })
  })
  const runs = await Promise.all(
    [...FONT_POLICIES].map(async (policy) => {
      const png = `${policy}.png`
      const options = ['--font-policy', policy, '--output', png]
      const { exitCode, stderr } = await kalka.run(['export', file, ...options])
      return [policy, { exitCode, said: stderr.includes('Font substitution: Definitely Missing') }]
    })
  )
  expect(Object.fromEntries(runs)).toEqual({
    warn: { exitCode: 0, said: true },
    strict: { exitCode: 1, said: true },
    allow: { exitCode: 0, said: false }
  })
  expect(await kalka.list()).toEqual(['allow.png', 'text.fig', 'warn.png'])
})
