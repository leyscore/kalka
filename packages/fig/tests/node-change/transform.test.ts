import { expect, test } from 'bun:test'

import { computeExportTransform } from '#fig/node-change/basics'
import { convertFigmaTransformProps } from '#fig/node-change/convert'

import { SceneGraph } from '@kalka/scene-graph'
import { getNodeLocalMatrix } from '@kalka/scene-graph/coordinate'

const FLIPS = [
  { flipX: false, flipY: false },
  { flipX: true, flipY: false },
  { flipX: false, flipY: true },
  { flipX: true, flipY: true }
]

const TURNS = FLIPS.flatMap((flips) =>
  [0, 37, -90, 180].map((rotation) => ({ ...flips, rotation }))
)
const LAYERS = [
  { type: 'RECTANGLE', width: 100, height: 40 },
  { type: 'LINE', width: 100, height: 0 }
] as const

test.each(LAYERS.flatMap((layer) => TURNS.map((turn) => ({ ...layer, ...turn }))))(
  'draws a layer the same once written and read back: %o',
  ({ type, ...turn }) => {
    const graph = new SceneGraph()
    const layer = graph.createNode(type, graph.getPages()[0].id, { x: 10, y: 20, ...turn })

    const read = convertFigmaTransformProps({
      type,
      size: { x: layer.width, y: layer.height },
      transform: computeExportTransform(layer)
    })

    const drawn = getNodeLocalMatrix(layer)
    getNodeLocalMatrix({ ...layer, ...read }).forEach((value, index) => {
      expect(value).toBeCloseTo(drawn[index], 6)
    })
  }
)

test('draws a rotated line where Figma has it', () => {
  // A vertical divider in Figma: a line turned a quarter, from (10, 20) down to (10, 120).
  const transform = { m00: 0, m01: -1, m02: 10, m10: 1, m11: 0, m12: 20 }
  const graph = new SceneGraph()
  const line = graph.createNode(
    'LINE',
    graph.getPages()[0].id,
    convertFigmaTransformProps({ type: 'LINE', size: { x: 100, y: 0 }, transform })
  )

  const [, , x, , , y] = getNodeLocalMatrix(line)

  expect([x, y]).toEqual([10, 20])
})
