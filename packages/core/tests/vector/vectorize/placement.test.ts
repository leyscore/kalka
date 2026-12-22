import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { FigmaAPI } from '@kalka/core'
import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { importSVG } from '@kalka/core/tools'
import { resolveVectorFramePlacement } from '@kalka/core/vector'
import { SceneGraph } from '@kalka/scene-graph'

async function importVectors(svg: string) {
  const graph = new SceneGraph()
  await importSVG.execute(new FigmaAPI(graph), { svg })
  return { graph, vectors: [...graph.getAllNodes()].filter((node) => node.type === 'VECTOR') }
}

describe('SVG vector placement', () => {
  test('keeps stroke caps and joins after a .fig round trip', async () => {
    const { graph } = await importVectors(
      '<svg viewBox="0 0 24 24"><path d="M8 2v4m8-4v4" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="bevel"/></svg>'
    )

    const bytes = await exportFigFile(graph)
    const reopened = await parseFigFile(bytes.buffer as ArrayBuffer)
    const vector = expectDefined(
      [...reopened.getAllNodes()].find((node) => node.type === 'VECTOR'),
      'reopened vector'
    )

    expect(vector.strokeCap).toBe('ROUND')
    expect(vector.strokeJoin).toBe('BEVEL')
    expect(vector.strokes.map(({ cap, join }) => ({ cap, join }))).toEqual([
      { cap: 'ROUND', join: 'BEVEL' }
    ])
  })

  test('fills open subpaths of a filled path but does not stroke their closing edges', async () => {
    const ring = 'M0 0h24v24H0M6 6v12h12V6z'
    const { vectors } = await importVectors(
      `<svg viewBox="0 0 24 24"><path d="${ring}"/><path d="${ring}" stroke="#000"/></svg>`
    )
    const [filled, stroked] = vectors.map((vector) => expectDefined(vector.vectorNetwork))

    expect(filled.regions.flatMap((region) => region.loops)).toHaveLength(2)
    expect(stroked.regions.flatMap((region) => region.loops)).toHaveLength(1)
  })
})

describe('the frame that replaces an image', () => {
  const image = { x: 10, y: 20, width: 200, height: 100, rotation: 0 }
  const untouched = { x: 10, y: 20, width: 200, height: 100, offsetX: 0, offsetY: 0 }

  test('is as tight as what was drawn from it', () => {
    const content = { x: 25, y: 10, width: 150, height: 80 }
    const expected = { x: 35, y: 30, width: 150, height: 80, offsetX: 25, offsetY: 10 }
    expect(resolveVectorFramePlacement(image, content)).toEqual(expected)
  })

  test.each([
    ['is turned', { rotation: 30 }, { x: 25, y: 10, width: 150, height: 80 }],
    ['is filled but for less than half a pixel', {}, { x: 0, y: 0, width: 199.6, height: 100 }],
    ['gave nothing', {}, { x: 5, y: 5, width: 0, height: 80 }]
  ])('stays where the image was when it %s', (_, change, content) => {
    expect(resolveVectorFramePlacement({ ...image, ...change }, content)).toEqual(untouched)
  })
})
