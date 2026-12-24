import { describe, expect, test } from 'bun:test'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { ImportedSVG } from '#core-tests/helpers/svg-import'

import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { initCodec } from '@kalka/core/kiwi'
import { resolveVectorFramePlacement } from '@kalka/core/vector'

test('the ends and corners of an imported stroke are still the same in a saved document', async () => {
  await initCodec()
  const svg = new ImportedSVG(
    '<path d="M10 20H90L50 80" fill="none" stroke="#000" stroke-width="4" stroke-linecap="round" stroke-linejoin="bevel"/>'
  )
  const saved = await parseFigFile(bufferOf(await exportFigFile(svg.graph)))
  const lines = [...saved.getAllNodes()].filter(({ type }) => type === 'VECTOR')
  const round = expect.objectContaining({ cap: 'ROUND', join: 'BEVEL' })

  expect(lines).toMatchObject([{ strokeCap: 'ROUND', strokeJoin: 'BEVEL', strokes: [round] }])
})

test('an outline left open is filled as if it were closed, unless it has a stroke', () => {
  // The outer square stops before its last side; the inner one is closed.
  const squares = 'M0 0H100V100H0M25 25V75H75V25z'
  const svg = new ImportedSVG(`<path d="${squares}"/><path d="${squares}" stroke="#000"/>`)
  const filledLoops = svg
    .drawn()
    .map(({ vectorNetwork }) => vectorNetwork?.regions.flatMap(({ loops }) => loops).length)
  expect(filledLoops).toEqual([2, 1])
})

describe('the frame that replaces an image', () => {
  const image = { x: 10, y: 20, width: 200, height: 100, rotation: 0 }
  const untouched = {
    frame: { x: 10, y: 20, width: 200, height: 100 },
    inset: { x: 0, y: 0 }
  }

  test('is as tight as what was drawn from it', () => {
    const content = { x: 25, y: 10, width: 150, height: 80 }
    const expected = {
      frame: { x: 35, y: 30, width: 150, height: 80 },
      inset: { x: 25, y: 10 }
    }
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
