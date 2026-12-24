import { describe, expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { BLUE, matrix, RED } from '#fig-tests/helpers/records'
import {
  applyStyleRefsToFields,
  convertEffects,
  convertFills,
  convertStrokes,
  setVariableColorResolver
} from '#fig/node-change/index'

import type { NodeChange, Paint } from '@kalka/kiwi/fig/codec'

const BLACK = { r: 0, g: 0, b: 0, a: 1 }

test('a paint or an effect that says little is what Figma takes it for', () => {
  expect(convertFills([{ type: 'SOLID' }])).toMatchObject([
    { color: BLACK, opacity: 1, visible: true }
  ])
  expect(convertEffects([{ type: 'DROP_SHADOW' }])).toMatchObject([
    { type: 'DROP_SHADOW', radius: 0, visible: true }
  ])
})

// Kalka draws a paint at its opacity, and its colour has no say in that.
test('a colour from a variable gives its alpha to the paint', () => {
  setVariableColorResolver(() => ({ ...RED, a: 0.4 }))
  try {
    const colorVar = { value: { alias: { guid: guid(2) } } }
    const bound: Paint = { type: 'SOLID', color: BLACK, colorVar }
    for (const convert of [convertFills, convertStrokes])
      expect(convert([bound])).toMatchObject([{ color: RED, opacity: 0.4 }])
  } finally {
    setVariableColorResolver(null)
  }
})

test('a layer that names a style has the paints of that style', () => {
  const fillPaints: Paint[] = [{ type: 'SOLID', visible: true }]
  const style: NodeChange = { type: 'RECTANGLE', styleType: 'FILL', fillPaints }
  const fields: Record<string, unknown> = { styleIdForFill: { guid: guid(3, 2) } }
  applyStyleRefsToFields(new Map([['2:3', style]]), fields)
  expect(fields.fillPaints).toEqual(fillPaints)
})

describe('a stroke', () => {
  test('can be a gradient', () => {
    const stops = [RED, BLUE].map((color, position) => ({ color, position }))
    const paint: Paint = { type: 'GRADIENT_LINEAR', stops, transform: matrix(0, 0) }
    expect(convertStrokes([paint], 2, 'OUTSIDE')).toMatchObject([
      {
        type: 'GRADIENT_LINEAR',
        gradientStops: stops,
        gradientTransform: { m00: 1, m11: 1 },
        weight: 2,
        align: 'OUTSIDE'
      }
    ])
  })

  test.each([
    ['FIT', 'FIT'],
    // What Figma calls Crop is this in its files.
    ['STRETCH', 'CROP']
  ] as const)('can be an image, whose scale mode %s is %s', (imageScaleMode, read) => {
    const paint: Paint = { type: 'IMAGE', image: { hash: 'abc123' }, imageScaleMode }
    expect(convertStrokes([paint], 1, 'INSIDE')).toMatchObject([
      { type: 'IMAGE', imageHash: 'abc123', imageScaleMode: read }
    ])
  })
})
