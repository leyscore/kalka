import { expect, test } from 'bun:test'

import { INK, line, solid } from '#core-tests/helpers/canvas/stage'

import { exportFigFile, FigmaAPI, parseFigFile, SceneGraph } from '@kalka/core'
import { getFillOkHCL, getStrokeOkHCL, okhclToRGBA } from '@kalka/scene-graph/color'

const SKY = { h: 230, c: 0.1, l: 0.75, a: 0.6 }
const PLUM = { h: 330, c: 0.07, l: 0.4 }
/** A layer whose second fill and only stroke were set in OkHCL by a plugin. */
function painted() {
  const graph = new SceneGraph()
  const { id } = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    fills: [solid(INK), solid(INK)],
    strokes: [line(INK, 2)]
  })
  const layer = new FigmaAPI(graph).wrapNode(id)
  layer.setFillOkHCL(SKY, 1)
  layer.setStrokeOkHCL(PLUM)
  return { graph, layer }
}

test('a plugin sets a paint in OkHCL, which colors it and is read back', () => {
  const { layer } = painted()
  expect(layer.fills[1].color).toEqual(okhclToRGBA(SKY))
  expect(layer.strokes[0].color).toEqual(okhclToRGBA({ ...PLUM, a: 1 }))
  expect(layer.getFillOkHCL(1)).toMatchObject({ kind: 'fill', index: 1, color: SKY })
  expect(layer.getStrokeOkHCL()).toMatchObject({ kind: 'stroke', index: 0, color: PLUM })
  expect(layer.getFillOkHCL()).toBeNull()
})

test('a .fig file keeps the OkHCL colors of its layers', async () => {
  const { graph, layer } = painted()
  const opened = await parseFigFile(new Uint8Array(await exportFigFile(graph)).buffer)
  const saved = [...opened.getAllNodes()].find(({ name }) => name === layer.name)
  if (!saved) throw new Error('The layer is gone')
  expect(getFillOkHCL(saved, 1)).toEqual(layer.getFillOkHCL(1))
  expect(getStrokeOkHCL(saved, 0)).toEqual(layer.getStrokeOkHCL())
})
