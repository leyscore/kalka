import { describe, expect, test } from 'bun:test'

import {
  BLUE,
  instanceOf,
  layer,
  matrix,
  openLayers,
  override,
  solidPaint
} from '#fig-tests/helpers/records'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { getNodeLocalMatrix } from '@kalka/scene-graph'

const SCALES = { horizontalConstraint: 'SCALE', verticalConstraint: 'SCALE' } as const

/** Opens an instance whose one layer Figma saved a layout for, or an instance of that instance. */
function saved(
  fields: NodeChange,
  layout: object,
  { copy = false, blobs = [] as Uint8Array[] } = {}
) {
  const inner = layer(fields.type ?? 'TEXT', {
    name: 'Inner',
    size: { x: 100, y: 20 },
    transform: matrix(8, 9),
    ...fields
  })
  const component = layer('SYMBOL', {}, [inner])
  const shown = instanceOf(component, { derivedSymbolData: [override([inner], layout)] })
  const again = instanceOf(shown)
  const { at } = openLayers([component, shown, again], { blobs, derivedBounds: true })
  return at(copy ? again : shown, 'Inner')
}

describe('the layout Figma saved for a layer of an instance', () => {
  test('a size alone leaves the layer where it is', () => {
    expect(saved({}, { size: { x: 184, y: 36 } })).toMatchObject({
      x: 8,
      y: 9,
      width: 184,
      height: 36
    })
  })

  test('is taken for a layer that stretches, which nothing else resizes', () => {
    const stretches = { horizontalConstraint: 'STRETCH', verticalConstraint: 'STRETCH' } as const

    expect(saved(stretches, { size: { x: 232, y: 20 } })).toMatchObject({ width: 232, height: 20 })
    expect(saved(stretches, {})).toMatchObject({ width: 100, height: 20 })
  })

  test.each<[string, object]>([
    ['a transform', { transform: matrix(78, 790, [0, -1, -1, 0]) }],
    ['a size', { size: { x: 76, y: 50 } }]
  ])('%s keeps a layer turned and mirrored as it was', (_, layout) => {
    const transform = matrix(78, 790, [0, -1, -1, 0])
    const vector = saved({ type: 'VECTOR', size: { x: 24, y: 24 }, transform }, layout)

    for (const [at, value] of [0, -1, 78, -1, 0, 790].entries()) {
      expect(getNodeLocalMatrix(vector)[at]).toBeCloseTo(value, 9)
    }
  })

  test.each([false, true])(
    'outlines of text are placed letter by letter (in a copy: %p)',
    (copy) => {
      const outline = new Uint8Array([0])
      const glyph = {
        commandsBlob: 0,
        position: { x: 4, y: 15 },
        fontSize: 14,
        firstCharacter: 0,
        advance: 1,
        rotation: 0.5
      }
      const text = saved(
        { textData: { characters: 'Menu' } },
        {
          size: { x: 56, y: 21 },
          derivedTextData: { layoutSize: { x: 56, y: 21 }, glyphs: [glyph] }
        },
        { copy, blobs: [outline] }
      )

      expect([text.width, text.height]).toEqual([56, 21])
      expect(text.derivedTextGlyphs).toEqual([
        {
          commandsBlob: outline,
          x: 4,
          y: 15,
          fontSize: 14,
          firstCharacter: 0,
          rotation: 0.5,
          advance: 14
        }
      ])
    }
  )
})

describe('an icon shown smaller', () => {
  const stroke = { strokeWeight: 2, strokePaints: [solidPaint(BLUE)] }

  test.each([
    ['its strokes keep their weight', {}, {}, 2],
    [
      'a thinner stroke of its own is no scale',
      { uniformScaleFactor: 1 },
      { strokeWeight: 2 / 3 },
      2
    ],
    [
      'a scale thins them, whatever its own stroke',
      { uniformScaleFactor: 2 / 3 },
      { strokeWeight: 2 / 3 },
      4 / 3
    ]
  ])('%s', (_, scale, own, weight) => {
    const line = layer('VECTOR', { name: 'Line', size: { x: 4, y: 8 }, ...SCALES, ...stroke })
    const icon = layer('SYMBOL', { size: { x: 24, y: 24 } }, [line])
    const symbolData = { symbolID: icon.record.guid, ...scale }
    const shown = layer('INSTANCE', { size: { x: 16, y: 16 }, symbolData, ...own })

    for (const derivedBounds of [false, true]) {
      const { at } = openLayers([icon, shown], { derivedBounds })
      expect(at(shown, 'Line').strokes).toMatchObject([{ color: BLUE }])
      expect(at(shown, 'Line').strokes[0].weight).toBeCloseTo(weight, 6)
    }
  })

  test('outlines saved at that size are not scaled again', () => {
    /** A path that only moves to a point. */
    const pathTo = (at: number) => {
      const view = new DataView(new ArrayBuffer(9))
      view.setUint8(0, 1)
      for (const offset of [1, 5]) view.setFloat32(offset, at, true)
      return new Uint8Array(view.buffer)
    }
    const outline = (commandsBlob: number) => [{ commandsBlob, windingRule: 'NONZERO' as const }]
    const shape = layer('VECTOR', {
      name: 'Shape',
      size: { x: 12, y: 12 },
      ...SCALES,
      fillGeometry: outline(0)
    })
    const icon = layer('SYMBOL', { size: { x: 24, y: 24 } }, [shape])
    const shown = instanceOf(icon, {
      size: { x: 16, y: 16 },
      derivedSymbolData: [override([shape], { size: { x: 8, y: 8 }, fillGeometry: outline(1) })]
    })
    const { at } = openLayers([icon, shown], {
      blobs: [pathTo(12), pathTo(6)],
      derivedBounds: true
    })

    expect(at(shown, 'Shape').fillGeometry[0].commandsBlob).toEqual(pathTo(6))
  })
})
