import { describe, expect, test } from 'bun:test'

import { convertEffects } from '../src/paint'
import { importNode, importNodes, layer } from './import'

const BLUE = { r: 64 / 255, g: 148 / 255, b: 208 / 255, a: 1 }

test('a node without anything set has the format’s defaults', () => {
  expect(importNode({ type: 'rectangle' })).toMatchObject({
    name: 'rectangle',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    opacity: 1,
    visible: true,
    clipsContent: false,
    fills: [],
    strokes: [],
    effects: [],
    layoutMode: 'NONE',
    minWidth: null
  })
})

describe('the look of a node', () => {
  test('has a fill for each colour, whichever way it is written', () => {
    expect(importNode({ type: 'frame', fill: '#4094D0' }).fills).toEqual([
      { type: 'SOLID', visible: true, opacity: 1, color: BLUE }
    ])
    const { fills } = importNode({
      type: 'frame',
      fill: ['#00000080', { type: 'color', color: '#4094D0', enabled: false }]
    })
    expect(fills.map(({ visible }) => visible)).toEqual([true, false])
    expect(fills[0].opacity).toBeCloseTo(0.5, 2)
    expect(fills[1].color).toEqual(BLUE)
  })

  test('has one stroke, as thick as its thickest side', () => {
    const node = importNode({
      type: 'frame',
      stroke: { align: 'inside', thickness: { top: 1, left: 3 }, fill: '#4094D0', join: 'round' }
    })

    expect(node.strokes).toMatchObject([{ color: BLUE, weight: 3, align: 'INSIDE' }])
    expect(node).toMatchObject({
      independentStrokeWeights: true,
      borderTopWeight: 1,
      borderRightWeight: 0,
      borderBottomWeight: 0,
      borderLeftWeight: 3,
      strokeJoin: 'ROUND',
      strokeCap: 'NONE'
    })
  })

  test('has no stroke without a colour for it', () => {
    const node = importNode({
      type: 'frame',
      stroke: { align: 'center', thickness: 2, cap: 'round' }
    })

    expect(node.strokes).toEqual([])
    expect(node.strokeCap).toBe('NONE')
  })

  test('has its shadows, and none of the other effects', () => {
    const effects = convertEffects([
      { type: 'shadow', blur: 8, offset: { x: 0, y: 2 } },
      { type: 'background_blur', blur: 4 },
      { type: 'shadow', shadowType: 'inner', color: '#4094D0', spread: 1 }
    ])

    expect(effects).toMatchObject([
      { type: 'DROP_SHADOW', radius: 8, spread: 0, offset: { x: 0, y: 2 }, color: { a: 0.25 } },
      { type: 'INNER_SHADOW', radius: 0, spread: 1, offset: { x: 0, y: 0 }, color: BLUE }
    ])
  })

  test('has one corner radius or four', () => {
    expect(importNode({ type: 'frame', cornerRadius: 6 })).toMatchObject({
      cornerRadius: 6,
      independentCorners: false
    })
    expect(importNode({ type: 'frame', cornerRadius: [1, 2, 3] })).toMatchObject({
      independentCorners: true,
      topLeftRadius: 1,
      topRightRadius: 2,
      bottomRightRadius: 3,
      bottomLeftRadius: 0
    })
  })
})

describe('text', () => {
  test('is as wide as its words when it has no width, and on one line on its own', () => {
    expect(importNode({ type: 'text', content: 'Label', fontSize: 20 })).toMatchObject({
      text: 'Label',
      fontFamily: 'Inter',
      fontWeight: 400,
      width: 65,
      height: 24,
      textAutoResize: 'NONE'
    })
    expect(importNode({ type: 'text', content: '' }).width).toBe(0)
  })

  test('keeps a width it is given, even none', () => {
    const growth = { type: 'text', content: 'Label', textGrowth: 'fixed-width' }

    expect(importNode({ ...growth, width: 0 })).toMatchObject({
      width: 0,
      height: 20,
      textAutoResize: 'HEIGHT'
    })
    expect(importNode(growth).width).toBeCloseTo(45.5)
  })

  test('grows both ways in a container that lays it out', () => {
    const graph = importNodes([
      { id: 'row', type: 'frame', children: [{ id: 'label', type: 'text', content: 'Hi' }] }
    ])

    expect(layer(graph, 'label')).toMatchObject({ height: 20, textAutoResize: 'WIDTH_AND_HEIGHT' })
  })

  test('has line heights as pixels or as multiples of its size', () => {
    expect(importNode({ type: 'text', fontSize: 20, lineHeight: 1.5 }).lineHeight).toBe(30)
    expect(importNode({ type: 'text', fontSize: 20, lineHeight: 24 }).lineHeight).toBe(24)
  })

  test('has weights and alignments by name', () => {
    expect(
      importNode({
        type: 'text',
        fontWeight: 'semibold',
        textAlign: 'end',
        textAlignVertical: 'end',
        letterSpacing: 0.5
      })
    ).toMatchObject({
      fontWeight: 600,
      textAlignHorizontal: 'RIGHT',
      textAlignVertical: 'BOTTOM',
      letterSpacing: 0.5
    })
  })

  test('of an icon is its name in the icon font', () => {
    expect(importNode({ type: 'icon_font', iconFontName: 'home', weight: 200 })).toMatchObject({
      name: 'home',
      text: 'home',
      fontFamily: 'Material Symbols Sharp',
      fontWeight: 200
    })
  })
})

describe('a path', () => {
  const cornersOf = (geometry: string) =>
    importNode({ type: 'path', geometry, width: 40, height: 10 }).vectorNetwork?.vertices.map(
      ({ x, y }) => [x, y]
    )

  test('is stretched from the origin to the size of its node', () => {
    expect(cornersOf('M2 2L22 2L22 22Z')).toEqual([
      [0, 0],
      [40, 0],
      [40, 10]
    ])
  })

  test('stays as it is when it is flat, or has that size already', () => {
    expect(cornersOf('M5 5L9 5')).toEqual([
      [5, 5],
      [9, 5]
    ])
    expect(cornersOf('M1 1L41 1L41 11Z')?.[0]).toEqual([1, 1])
  })
})
