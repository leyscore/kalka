import { expect, spyOn, test } from 'bun:test'

import { INK, RED, solid, withStage } from '#core-tests/helpers/canvas/stage'
import type { RuntimeEffect } from 'canvaskit-wasm'

import type { Fill } from '@kalka/scene-graph'

const WHITE = { r: 1, g: 1, b: 1, a: 1 }

const diamond = ([m00, m01, m02, m10, m11, m12]: number[], colors: (typeof INK)[]): Fill => ({
  ...solid(INK),
  type: 'GRADIENT_DIAMOND',
  gradientStops: colors.map((color, at) => ({ color, position: at / (colors.length - 1) })),
  gradientTransform: { m00, m01, m02, m10, m11, m12 }
})

test('a diamond gradient is as far from its middle along an edge as at a corner', async () => {
  const drawing = await withStage((stage) => {
    const fills = [diamond([1, 0, 0, 0, 1, 0], [INK, WHITE])]
    stage.add('RECTANGLE', { width: 81, height: 81, fills })
    return stage.draw()
  })
  const gray = (x: number, y: number) => drawing.at(x, y)[0]
  expect(gray(40, 40)).toBe(0)
  // Halfway along both sides is as far as the whole way along one.
  expect([gray(60, 60), gray(20, 60), gray(40, 80)]).toEqual([
    gray(80, 40),
    gray(0, 40),
    gray(40, 0)
  ])
  expect(gray(50, 50)).toBeWithin(120, 136)
  expect(gray(0, 0)).toBe(255)
})

test('a turned and stretched one passes its stops where the transform puts them', async () => {
  const drawing = await withStage((stage) => {
    // Turned a quarter, and half as tall as it is wide.
    const fills = [diamond([0, 2, -0.51, -1, 0, 1.005], [INK, RED, WHITE])]
    stage.add('RECTANGLE', { width: 100, height: 100, fills })
    return stage.draw()
  })
  expect(drawing.at(50, 50)).toEqual([0, 0, 0, 255])
  for (const step of [3, 6, 9, 13])
    expect(drawing.at(50 + step * 2, 50)).toEqual(drawing.at(50, 50 + step))
  const [red, green] = drawing.at(50, 59)
  expect([red > 160, red < 215, green]).toEqual([true, true, 0])
  expect(drawing.at(50, 63)).toEqual([255, 10, 10, 255])
  expect(drawing.at(50, 80)).toEqual([255, 255, 255, 255])
})

test('its program is built once and freed with the renderer', async () => {
  const programs = await withStage((stage) => {
    const make = spyOn(stage.ck.RuntimeEffect, 'Make')
    try {
      const fills = [diamond([1, 0, 0, 0, 1, 0], [INK, WHITE])]
      stage.add('RECTANGLE', { width: 20, height: 20, fills })
      stage.draw()
      stage.add('RECTANGLE', { x: 30, width: 20, height: 20, fills })
      stage.draw()
      return make.mock.results.map(({ value }) => value as RuntimeEffect | null)
    } finally {
      make.mockRestore()
    }
  })
  expect(programs.map((program) => program?.isDeleted())).toEqual([true])
})
