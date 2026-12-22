import { expect, test } from 'bun:test'

import { parseFixture } from '#core-tests/helpers/fig/fixtures'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'

import { named, reopen } from './reopen'

/** How far, at most, the points of a layer moved on the page when it was saved and opened again. */
async function drift(graph: SceneGraph, name: string, pointsOf: (node: SceneNode) => number[]) {
  const onPage = (of: SceneGraph) => {
    const node = named(of, name)
    return Matrix.mapPoints(getWorldMatrix(node, of), pointsOf(node))
  }
  const before = onPage(graph)
  const after = onPage(await reopen(graph))
  expect(after).toHaveLength(before.length)
  return Math.max(...before.map((value, index) => Math.abs(after[index] - value)))
}

test.each([
  [0, { x: 100, y: 200, width: 300, height: 150 }],
  [30, { x: 100, y: 200, width: 300, height: 150 }],
  [-45, { x: 100, y: 200, width: 300, height: 150 }],
  [90, { x: 100, y: 200, width: 300, height: 150 }],
  [137, { x: 100, y: 200, width: 300, height: 150 }],
  [62, { x: -37.5, y: 412.9, width: 88, height: 220 }]
])('a layer turned by %i° keeps its corners in place', async (rotation, box) => {
  const graph = new SceneGraph()
  graph.createNode('RECTANGLE', graph.getPages()[0].id, { name: 'Card', rotation, ...box })
  const corners = ({ width, height }: SceneNode) => [0, 0, width, 0, width, height, 0, height]

  expect(await drift(graph, 'Card', corners)).toBeLessThan(0.005)
})

// Its glyphs, their outlines and a box larger than the path all have to move together.
test.each<[string, (node: SceneNode) => Partial<SceneNode>]>([
  ['left straight', () => ({ rotation: 0 })],
  ['turned', () => ({ rotation: 30 })],
  ['turned the other way', () => ({ rotation: -55 })],
  ['turned a quarter', () => ({ rotation: 90 })],
  ['moved', ({ x, y }) => ({ x: x + 120, y: y - 45 })]
])('text around a circle, %s, keeps its letters in place', async (_how, edit) => {
  const graph = await parseFixture('circle-text.fig')
  const text = named(graph, 'ArnoCoenen.art')
  graph.updateNode(text.id, edit(text))
  const letters = (node: SceneNode) => (node.derivedTextGlyphs ?? []).flatMap(({ x, y }) => [x, y])
  expect(letters(named(graph, 'ArnoCoenen.art'))).not.toBeEmpty()

  expect(await drift(graph, 'ArnoCoenen.art', letters)).toBeLessThan(0.05)
})
