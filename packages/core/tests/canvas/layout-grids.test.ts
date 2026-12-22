import { expect, test } from 'bun:test'

import { BLUE, withStage } from '#core-tests/helpers/canvas/stage'

import type { LayoutGrid, SceneNode } from '@kalka/scene-graph'
import { createDefaultNode } from '@kalka/scene-graph'

import { drawLayoutGrids, hasLayoutGrids, layoutGridPaints } from '#core/canvas/layout-grids'

const FRAME = { width: 90, height: 60 }
const frame = (props: Partial<SceneNode> = {}) =>
  createDefaultNode(() => 'frame', 'FRAME', { ...FRAME, ...props })

/** A frame with these grids as its .fig file wrote them. */
function saved(...layoutGrids: unknown[]): SceneNode {
  const node = frame()
  node.source.fig.rawNodeFields = { layoutGrids }
  return node
}

/** What the frame's grids cover: x, y, width and height of each part. */
const covered = (node: SceneNode) => layoutGridPaints(node).flatMap(({ rects }) => rects)

const COLUMNS: LayoutGrid = { pattern: 'COLUMNS', count: 2, sectionSize: 20, gutterSize: 5 }

test.each([
  ['columns from the left', { ...COLUMNS, alignment: 'MIN', offset: 10 }, [10, 35], 20],
  [
    'columns that share the width',
    { ...COLUMNS, alignment: 'STRETCH', offset: 5 },
    [5, 47.5],
    37.5
  ],
  [
    'as a .fig file calls them',
    { pattern: 'STRIPES', axis: 'X', type: 'MIN', numSections: 2, sectionSize: 20, gutterSize: 5 },
    [0, 25],
    20
  ]
] as const)('%s run the whole height of the frame', (_, grid, lefts, width) => {
  expect(covered(saved(grid))).toEqual(lefts.map((x) => [x, 0, width, FRAME.height]))
})

test.each([
  ['a plugin', { pattern: 'ROWS', count: 2, alignment: 'MIN' }],
  ['a .fig file', { pattern: 'STRIPES', axis: 'Y', numSections: 2, type: 'MIN' }]
] as const)('rows from %s run the whole width', (_, grid) => {
  const rows = saved({ ...grid, sectionSize: 12, gutterSize: 3, offset: 6 })
  expect(covered(rows)).toEqual([
    [0, 6, FRAME.width, 12],
    [0, 21, FRAME.width, 12]
  ])
})

test('a square grid has a line at each step, down the frame and then across', () => {
  expect(covered(saved({ pattern: 'GRID', sectionSize: 40, offset: 5 }))).toEqual([
    [5, 0, 1, FRAME.height],
    [45, 0, 1, FRAME.height],
    [85, 0, 1, FRAME.height],
    [0, 5, FRAME.width, 1],
    [0, 45, FRAME.width, 1]
  ])
})

test('grids that are hidden or have no size show nothing', () => {
  for (const grid of [
    { ...COLUMNS, visible: false },
    { ...COLUMNS, count: 0 },
    { ...COLUMNS, sectionSize: 0 },
    { pattern: 'GRID', sectionSize: 0 },
    // Only columns and rows can stretch.
    { pattern: 'GRID', alignment: 'STRETCH', sectionSize: 0 },
    null,
    'columns'
  ])
    expect(hasLayoutGrids(saved(grid))).toBe(false)
  expect(hasLayoutGrids(frame())).toBe(false)
  expect(hasLayoutGrids(saved({ ...COLUMNS, visible: false }, COLUMNS))).toBe(true)
})

test('the grids of the document replace those its file had', () => {
  const node = saved({ ...COLUMNS, sectionSize: 1 })
  node.layoutGrids = [{ ...COLUMNS, alignment: 'MIN', color: BLUE }]
  expect(layoutGridPaints(node)).toEqual([
    {
      color: BLUE,
      rects: [
        [0, 0, 20, FRAME.height],
        [25, 0, 20, FRAME.height]
      ]
    }
  ])
})

test('grids are drawn in their color', async () => {
  await withStage(({ ck, renderer, surface }) => {
    const node = frame({ layoutGrids: [{ ...COLUMNS, alignment: 'MIN', color: BLUE }] })
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    drawLayoutGrids(renderer, canvas, node)
    surface.flush()
    const image = surface.makeImageSnapshot()
    const pixel = (x: number) =>
      Array.from(
        image.readPixels(x, 30, {
          width: 1,
          height: 1,
          colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul,
          colorSpace: ck.ColorSpace.SRGB
        }) ?? []
      )
    try {
      expect([10, 22, 30, 50].map(pixel)).toEqual([
        [0, 0, 255, 255],
        [0, 0, 0, 0],
        [0, 0, 255, 255],
        [0, 0, 0, 0]
      ])
    } finally {
      image.delete()
    }
  })
})
