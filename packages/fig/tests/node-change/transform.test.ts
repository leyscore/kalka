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

test.each(FLIPS.flatMap((flips) => [0, 37, -90, 180].map((rotation) => ({ ...flips, rotation }))))(
  'draws a layer the same once written and read back: %o',
  (turn) => {
    const graph = new SceneGraph()
    const layer = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
      x: 10,
      y: 20,
      width: 100,
      height: 40,
      ...turn
    })

    const read = convertFigmaTransformProps({
      size: { x: layer.width, y: layer.height },
      transform: computeExportTransform(layer)
    })

    const drawn = getNodeLocalMatrix(layer)
    getNodeLocalMatrix({ ...layer, ...read }).forEach((value, index) => {
      expect(value).toBeCloseTo(drawn[index], 6)
    })
  }
)
