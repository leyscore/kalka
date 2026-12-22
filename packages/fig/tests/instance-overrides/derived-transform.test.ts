import { expect, test } from 'bun:test'

import { shownBy } from '#fig-tests/helpers/occurrences'
import { idOf, instanceOf, layer, matrix, override } from '#fig-tests/helpers/records'

import { materializeInstance } from '@kalka/fig/instance-overrides'
import { getNodeLocalMatrix, SceneGraph } from '@kalka/scene-graph'

test.each([
  ['upright', matrix(8, 8)],
  ['turned and mirrored', matrix(78, 790, [0, -1, -1, 0])]
])('a layer that is %s stays so at the size saved for it in an instance', (_how, transform) => {
  const arrow = layer('VECTOR', { size: { x: 24, y: 24 }, transform })
  const component = layer('SYMBOL', {}, [arrow])
  const placed = instanceOf(component, {
    derivedSymbolData: [override([arrow], { size: { x: 184, y: 36 } })]
  })
  const shown = shownBy(placed, [component, placed], { derivedBounds: true })

  const graph = new SceneGraph()
  const [{ id: pageId }] = graph.getPages()
  const main = graph.createNode('COMPONENT', pageId)
  const ids = new Map([[idOf(component), main.id]])
  const { root } = materializeInstance(graph, pageId, shown, ids)
  const [drawn] = graph.getChildren(root.id)
  expect(drawn).toMatchObject({ width: 184, height: 36 })
  const { m00, m01, m02, m10, m11, m12 } = transform
  const near = [m00, m01, m02, m10, m11, m12].map((value) => expect.closeTo(value, 10) as unknown)
  expect<unknown[]>([...getNodeLocalMatrix(drawn)].slice(0, 6)).toEqual(near)
})
