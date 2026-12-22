import { afterEach, expect, test } from 'bun:test'

import { grab, release, square } from '#vue-tests/shared/input/resizing'
import { setStage, strikeStages, type Sketch, type Stage } from '#vue-tests/shared/input/stage'

import type { Fill } from '@kalka/scene-graph'
import { geometryBlobBounds } from '@kalka/scene-graph'
import { parseSVGPath } from '@kalka/scene-graph/parse-path'

afterEach(strikeStages)

const red: Fill = { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }

const vector: Sketch = [
  'VECTOR',
  [0, 0, 10, 10],
  {
    vectorNetwork: parseSVGPath('M0 0H10V10H0Z'),
    fillGeometry: [{ ...square(10), fills: [red] }],
    strokeGeometry: [square(5)]
  }
]

/** How wide the layer, its path, its fill and its stroke are; the last is half the others. */
function widths({ layer }: Stage) {
  const { width, vectorNetwork, fillGeometry, strokeGeometry } = layer('vector')
  expect(fillGeometry).toMatchObject([{ fills: [red] }])
  return {
    layer: width,
    path: Math.max(...(vectorNetwork?.vertices.map(({ x }) => x) ?? [])),
    fill: geometryBlobBounds(fillGeometry)?.width,
    stroke: geometryBlobBounds(strokeGeometry)?.width
  }
}

test.each([
  ['itself', 'vector', { vector }],
  ['its group', 'group', { group: ['GROUP', [0, 0, 10, 10], {}, { vector }] }]
] satisfies [string, string, Record<string, Sketch>][])(
  'a path, its fill and its stroke keep together as %s is resized, undone and redone',
  (_, resized, sketches) => {
    const s = setStage(sketches)
    const small = { layer: 10, path: 10, fill: 10, stroke: 5 }
    const large = { layer: 20, path: 20, fill: 20, stroke: 10 }
    expect(widths(s)).toEqual(small)

    release(s, grab(s, resized), [10, 10])
    expect(widths(s)).toEqual(large)
    s.editor.undo.undo()
    expect(widths(s)).toEqual(small)
    s.editor.undo.redo()
    expect(widths(s)).toEqual(large)
  }
)
