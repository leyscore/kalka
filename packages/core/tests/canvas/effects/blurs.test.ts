import { expect, test } from 'bun:test'

import { BLUE, effect, INK, RED, solid, withStage } from '#core-tests/helpers/canvas/stage'

const BOX = { x: 30, y: 30, width: 40, height: 40 }

test.each(['LAYER_BLUR', 'FOREGROUND_BLUR'] as const)(
  '%s softens the layer itself',
  async (type) => {
    await withStage((stage) => {
      stage.add('RECTANGLE', {
        ...BOX,
        fills: [solid(RED)],
        effects: [effect(type, { radius: 10 })]
      })
      const drawing = stage.draw()
      expect(drawing.alpha(50, 50)).toBeGreaterThan(250)
      expect(drawing.alpha(30, 50)).toBeWithin(100, 160)
      expect(drawing.alpha(25, 50)).toBeWithin(10, 100)
    })
  }
)

test('a background blur softens what is behind the layer, within its shape', async () => {
  await withStage((stage) => {
    stage.add('RECTANGLE', { width: 50, height: 100, fills: [solid(RED)] })
    stage.add('RECTANGLE', { x: 50, width: 50, height: 100, fills: [solid(BLUE)] })
    stage.add('RECTANGLE', {
      ...BOX,
      fills: [],
      effects: [effect('BACKGROUND_BLUR', { radius: 12 })]
    })
    const drawing = stage.draw()
    expect(drawing.at(48, 20)).toEqual([255, 0, 0, 255])
    const [r, , b] = drawing.at(48, 50)
    expect(r).toBeWithin(100, 200)
    expect(b).toBeWithin(60, 160)
  })
})

test('noise is speckled over the layer and stays inside its shape', async () => {
  await withStage((stage) => {
    const noise = effect('NOISE', { density: 1, noiseSize: 1, noiseType: 'MONOTONE' })
    const white = { r: 1, g: 1, b: 1, a: 1 }
    stage.add('ELLIPSE', { ...BOX, fills: [solid(white)], effects: [{ ...noise, color: INK }] })
    const drawing = stage.draw()
    expect(drawing.count(([r, , , alpha]) => alpha === 255 && r < 200)).toBeGreaterThan(100)
    expect(drawing.alpha(31, 31)).toBe(0)
  })
})
