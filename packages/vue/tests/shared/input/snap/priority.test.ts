import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages, type Sketch } from '#vue-tests/shared/input/stage'

import { computeSnap } from '@kalka/scene-graph'
import type { Rect } from '@kalka/scene-graph/primitives'

import { explicitSnapTargets } from '#vue/shared/input/explicit-snap-targets'
import {
  resolveObjectPixelSnap,
  type ExplicitSnapTarget,
  type GeometrySnapTarget
} from '#vue/shared/input/snap'

afterEach(strikeStages)

interface Around {
  near?: Sketch
  lines?: ExplicitSnapTarget[]
  points?: GeometrySnapTarget[]
  on?: ('objects' | 'pixelGrid')[]
  zoom?: number
}

const box = (x: number, y: number, width = 10, height = width): Rect => ({ x, y, width, height })

/** Where a box lands with this around it. */
function land(bounds: Rect, { near, lines, points, on, zoom = 1 }: Around = {}) {
  const { editor, layer } = setStage(near && { near })
  const isOn = (what: 'objects' | 'pixelGrid') => !on || on.includes(what)
  editor.state.snappingPreferences = {
    geometry: true,
    objects: isOn('objects'),
    pixelGrid: isOn('pixelGrid')
  }
  editor.state.zoom = zoom
  const targets = near ? [layer('near')] : []
  return resolveObjectPixelSnap(new Set(['moving']), bounds, targets, editor, lines, points)
}

describe('what moves lands on', () => {
  // Figma desktop 126 ends a move on whole pixels at any zoom, even from between them.
  test('a whole pixel, however close the view is, without a guide', () => {
    for (const zoom of [1, 16]) {
      const { correction, guides } = land(box(10.4, 20.6, 100, 80), { zoom })
      expect(correction).toEqual({ x: expect.closeTo(-0.4), y: expect.closeTo(0.4) })
      expect(guides).toEqual([])
    }
  })

  const near: Sketch = ['RECTANGLE', [103, 0, 50, 50]]
  const guide: ExplicitSnapTarget = {
    kind: 'canvas-guide',
    axis: 'x',
    position: 102.5,
    from: 0,
    to: 900
  }
  const point: GeometrySnapTarget = {
    kind: 'geometry',
    axis: 'x',
    position: 101.5,
    from: 20,
    to: 20
  }
  test.each<[string, Around, number, object]>([
    ['a layer before a pixel', { near }, 3, { position: 103 }],
    ['a guide before a layer', { near, lines: [guide] }, 2.5, guide],
    ['a point before a guide', { near, lines: [guide], points: [point] }, 1.5, point]
  ])('%s', (_, around, x, shown) => {
    const { correction, guides } = land(box(100, 10), around)
    expect(correction.x).toBe(x)
    expect(guides.filter(({ axis }) => axis === 'x')).toMatchObject([shown])
  })

  test('one line where two kinds of guide are, always the same', () => {
    const canvas: ExplicitSnapTarget = { ...guide, position: 100, to: 20 }
    const layout: ExplicitSnapTarget = { ...canvas, kind: 'layout-guide', from: 10, to: 30 }
    for (let time = 0; time < 2; time++)
      expect(land(box(99, 10), { lines: [canvas, layout], on: [] }).guides).toEqual([canvas])
  })

  test('none of the layers that move with it', () => {
    const { layer, id } = setStage({
      first: ['FRAME', [0, 0, 50, 50]],
      second: ['FRAME', [50, 0, 50, 50]]
    })
    const moving = new Set([id('first'), id('second')])
    const layers = [layer('first'), layer('second')]
    expect(computeSnap(moving, box(0.2, 0.2, 100, 50), layers, 5).guides).toEqual([])
  })
})

describe('the lines a frame or a page has to land on', () => {
  test('are its guides', () => {
    const { editor, page } = setStage()
    editor.addGuide(page, 'x', 102.5)
    expect(explicitSnapTargets(page, editor)).toMatchObject([
      { kind: 'canvas-guide', axis: 'x', position: 102.5 }
    ])
  })

  const linesOf = (props: Sketch[2]) => {
    const { editor, id } = setStage({ frame: ['FRAME', [100, 200, 300, 200], props] })
    return explicitSnapTargets(id('frame'), editor)
  }

  test('are both sides of its columns, where they are on the canvas', () => {
    const lines = linesOf({
      layoutGrids: [
        { pattern: 'COLUMNS', alignment: 'STRETCH', count: 2, offset: 20, gutterSize: 10 }
      ]
    })
    for (const position of [120, 245, 255, 380])
      expect(lines).toContainEqual({
        kind: 'layout-guide',
        axis: 'x',
        position,
        from: 200,
        to: 400
      })
  })

  test.each<[string, Sketch[2]]>([
    ['turned', { rotation: 30, layoutGrids: [{ pattern: 'COLUMNS', sectionSize: 50, count: 2 }] }],
    ['hidden', { layoutGrids: [{ pattern: 'GRID', sectionSize: 10, visible: false }] }]
  ])('are none when its grid is %s', (_, props) => {
    expect(linesOf(props)).toEqual([])
  })
})
