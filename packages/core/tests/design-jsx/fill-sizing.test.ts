import { describe, expect, test } from 'bun:test'

import { drawn } from '#core-tests/helpers/drawn'

import { sceneNodeToJSX } from '@kalka/design-jsx'
import { LayerSizing } from '@kalka/scene-graph'

import { computeAllLayouts } from '#core/layout'

/** The width that a layer fills in a parent of 300 × 200. */
const PARENTS = [
  ['a row', 'flex="row"', 300],
  ['a column', 'flex="col"', 300],
  ['a grid', 'grid columns="1fr 1fr" rows="1fr"', 150]
] as const

/** Draws a frame, and tells how its only layer is sized and what size that gives. */
async function measured(jsx: string) {
  const { graph, layer, children } = await drawn(jsx)
  computeAllLayouts(graph)
  const [{ id }] = children
  const child = graph.getNode(id)
  if (!child) throw new Error('The frame is empty')
  const sizing = (['HORIZONTAL', 'VERTICAL'] as const).map((axis) =>
    LayerSizing.of(graph, child).on(axis)
  )
  return { jsx: sceneNodeToJSX(layer.id, graph), size: [child.width, child.height], sizing }
}

describe.each(PARENTS)('a layer in %s', (_, parent, filled) => {
  test.each([
    ['its width', 'w="fill" h={40}', ['FILL', 'FIXED'], [filled, 40]],
    ['its height', 'w={40} h="fill"', ['FIXED', 'FILL'], [40, 200]],
    ['both', 'w="fill" h="fill"', ['FILL', 'FILL'], [filled, 200]]
  ])('fills %s, and is written so', async (_axis, attributes, sizing, size) => {
    const first = await measured(`<Frame ${parent} w={300} h={200}><Rect ${attributes} /></Frame>`)
    expect(first).toMatchObject({ sizing, size })
    expect(await measured(first.jsx)).toMatchObject({ sizing, size })
  })
})
