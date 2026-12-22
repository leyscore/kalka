import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { generatedCodeFor } from '@/app/code/generated'

import { solidPaint } from '#tests/helpers/editor/paint'
import { outline } from '#tests/helpers/vector-network'

test('Tailwind JSX draws an icon inside a button as SVG, not as a filled box', () => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0]?.id ?? graph.rootId
  const button = graph.createNode('FRAME', pageId, {
    name: 'Button',
    width: 120,
    height: 40,
    layoutMode: 'HORIZONTAL'
  })
  graph.createNode('VECTOR', button.id, {
    name: 'path',
    width: 20,
    height: 20,
    fills: [solidPaint(0.15, 0.39, 0.92)],
    vectorNetwork: outline(
      [
        [0, 10],
        [20, 10],
        [10, 0]
      ],
      true
    )
  })

  const { code } = generatedCodeFor('tailwind-jsx', graph, [button.id])
  expect(code).toContain('<svg')
  expect(code).toContain('<path')
  expect(code).not.toMatch(/<div[^>]*data-name="path"/)
})
