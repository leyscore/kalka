import { expect, test } from 'bun:test'

import { BLUE, GREEN, RED, solid, withStage } from '#core-tests/helpers/canvas/stage'

import type { BlendMode } from '@kalka/scene-graph'

import { initCanvasKit } from '@kalka/core/io'
import { skiaBlend } from '#core/canvas/paint/blend'

test('every Figma blend mode has its Skia one, and the normal ones draw over', async () => {
  const ck = await initCanvasKit()
  const { BlendMode: skia } = ck
  const expected = {
    NORMAL: skia.SrcOver,
    PASS_THROUGH: skia.SrcOver,
    DARKEN: skia.Darken,
    MULTIPLY: skia.Multiply,
    COLOR_BURN: skia.ColorBurn,
    LIGHTEN: skia.Lighten,
    SCREEN: skia.Screen,
    COLOR_DODGE: skia.ColorDodge,
    OVERLAY: skia.Overlay,
    SOFT_LIGHT: skia.SoftLight,
    HARD_LIGHT: skia.HardLight,
    DIFFERENCE: skia.Difference,
    EXCLUSION: skia.Exclusion,
    HUE: skia.Hue,
    SATURATION: skia.Saturation,
    COLOR: skia.Color,
    LUMINOSITY: skia.Luminosity
  } satisfies Partial<Record<BlendMode, unknown>>
  for (const [mode, blend] of Object.entries(expected))
    expect(skiaBlend(ck, mode as BlendMode)).toBe(blend)
})

test('a layer blends as a whole with what lies under it', async () => {
  await withStage((stage) => {
    stage.add('RECTANGLE', { width: 60, height: 60, fills: [solid({ r: 1, g: 1, b: 0, a: 1 })] })
    const frame = stage.add('FRAME', {
      x: 20,
      width: 60,
      height: 60,
      blendMode: 'MULTIPLY',
      fills: [solid(RED)]
    })
    // Green hides red inside the frame before the frame multiplies.
    stage.add('RECTANGLE', { width: 60, height: 30, fills: [solid(GREEN)] }, frame.id)
    const drawing = stage.draw()
    expect(drawing.at(40, 10)).toEqual([0, 255, 0, 255])
    expect(drawing.at(40, 50)).toEqual([255, 0, 0, 255])
    expect(drawing.at(70, 10)).toEqual([0, 255, 0, 255])
  })
})

test('a fill blends with the fills under it, and only it does', async () => {
  await withStage((stage) => {
    const props = { width: 40, height: 40 }
    stage.add('SECTION', { ...props, fills: [solid(RED), solid(BLUE, { blendMode: 'SCREEN' })] })
    stage.add('RECTANGLE', { ...props, y: 50, fills: [solid(RED), solid(BLUE)] })
    const drawing = stage.draw()
    expect(drawing.at(20, 20)).toEqual([255, 0, 255, 255])
    expect(drawing.at(20, 70)).toEqual([0, 0, 255, 255])
  })
})
