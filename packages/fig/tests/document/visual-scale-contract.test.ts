import { expect, test } from 'bun:test'

import { instanceOf, layer, openLayers, RED, solidPaint } from '#fig-tests/helpers/records'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

const shadow = (x: number, y: number, radius: number, spread: number) => ({
  type: 'DROP_SHADOW' as const,
  offset: { x, y },
  radius,
  spread
})

test('an instance at twice the scale draws at twice the size what is in it, not itself', () => {
  const look = { cornerRadius: 10, dashPattern: [2, 4], effects: [shadow(3, 5, 7, 9)] }
  const badge = layer('ROUNDED_RECTANGLE', {
    name: 'Badge',
    ...look,
    rectangleTopLeftCornerRadius: 2,
    rectangleTopRightCornerRadius: 4,
    rectangleBottomRightCornerRadius: 6,
    rectangleBottomLeftCornerRadius: 8
  })
  const stroke = { strokePaints: [solidPaint(RED)], strokeWeight: 1 }
  const component = layer('SYMBOL', { ...look, ...stroke, size: { x: 40, y: 20 } }, [badge])
  const placed = instanceOf(component, {
    symbolData: {
      symbolID: component.record.guid,
      uniformScaleFactor: 2
    } as NodeChange['symbolData'],
    // What the record of an instance says of itself is how it looks once scaled.
    size: { x: 80, y: 40 },
    cornerRadius: 12,
    strokeWeight: 3,
    dashPattern: [1, 1],
    effects: [shadow(1, 1, 2, 0)]
  })
  const { at } = openLayers([component, placed])

  expect(at(placed, 'Badge')).toMatchObject({
    cornerRadius: 20,
    topLeftRadius: 4,
    topRightRadius: 8,
    bottomRightRadius: 12,
    bottomLeftRadius: 16,
    dashPattern: [4, 8],
    effects: [{ offset: { x: 6, y: 10 }, radius: 14, spread: 18 }]
  })
  expect(at(placed)).toMatchObject({
    width: 80,
    height: 40,
    cornerRadius: 12,
    dashPattern: [1, 1],
    strokes: [{ weight: 3 }],
    effects: [{ offset: { x: 1, y: 1 }, radius: 2 }]
  })
})
