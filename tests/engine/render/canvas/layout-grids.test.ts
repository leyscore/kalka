import { describe, expect, test } from 'bun:test'

import { createDefaultNode } from '@kalka/scene-graph'
import type { SceneNode } from '@kalka/scene-graph'

import { hasLayoutGrids, layoutGridPaints } from '#core/canvas/layout-grids'

function nodeWithLayoutGrids(layoutGrids: unknown[]): SceneNode {
  const node = createDefaultNode(() => 'frame', 'FRAME', { width: 240, height: 160 })
  node.source.fig.rawNodeFields = { layoutGrids }
  return node
}

const bands = (node: SceneNode) => layoutGridPaints(node).flatMap(({ rects }) => rects)

describe('layout grids', () => {
  test('renders Figma plugin column grids', () => {
    const node = nodeWithLayoutGrids([
      {
        pattern: 'COLUMNS',
        visible: true,
        color: { r: 1, g: 0, b: 0, a: 0.1 },
        sectionSize: 48,
        gutterSize: 16,
        alignment: 'MIN',
        count: 4,
        offset: 16
      }
    ])

    expect(bands(node)).toEqual([
      [16, 0, 48, 160],
      [80, 0, 48, 160],
      [144, 0, 48, 160],
      [208, 0, 48, 160]
    ])
  })

  test('renders stretched column grids', () => {
    const node = nodeWithLayoutGrids([
      {
        pattern: 'COLUMNS',
        visible: true,
        color: { r: 1, g: 0, b: 0, a: 0.1 },
        gutterSize: 10,
        alignment: 'STRETCH',
        count: 3,
        offset: 15
      }
    ])

    const column = (240 - 2 * 15 - 2 * 10) / 3
    const widths = bands(node).map(([, , width]) => width)
    expect(widths).toHaveLength(3)
    for (const width of widths) expect(width).toBeCloseTo(column, 9)
    expect(bands(node)[2][0] + column).toBeCloseTo(240 - 15, 9)
  })

  test('renders Kiwi row grids', () => {
    const node = nodeWithLayoutGrids([
      {
        pattern: 'STRIPES',
        axis: 'Y',
        visible: true,
        color: { r: 0, g: 0, b: 1, a: 0.2 },
        sectionSize: 20,
        gutterSize: 10,
        type: 'MIN',
        numSections: 2,
        offset: 5
      }
    ])

    expect(bands(node)).toEqual([
      [0, 5, 240, 20],
      [0, 35, 240, 20]
    ])
  })

  test('skips malformed square grids', () => {
    const node = nodeWithLayoutGrids([{ pattern: 'GRID', alignment: 'STRETCH', sectionSize: 0 }])

    expect(hasLayoutGrids(node)).toBe(false)
  })

  test('skips hidden grids', () => {
    const node = nodeWithLayoutGrids([{ visible: false, sectionSize: 20, count: 2 }])

    expect(hasLayoutGrids(node)).toBe(false)
  })
})
