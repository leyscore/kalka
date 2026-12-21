import { expect, test } from 'bun:test'

import type { Fill } from '@kalka/scene-graph'

import { initCanvasKit } from '#cli/headless'
import { imagePlacement } from '#core/canvas/paint/images'

const LAYER = { width: 120, height: 80 }

async function place(fill: Partial<Fill>, width: number, height: number) {
  const [scaleX, , x, , scaleY, y] = imagePlacement(await initCanvasKit(), fill, LAYER, {
    width,
    height
  })
  return { scaleX, scaleY, x, y }
}

test.each([
  { width: 100, height: 100, scale: 0.8, x: 20, y: 0 },
  { width: 240, height: 80, scale: 0.5, x: 0, y: 20 },
  { width: 60, height: 40, scale: 2, x: 0, y: 0 }
])('FIT shows a whole $width × $height image, centered', async ({ width, height, scale, x, y }) => {
  const placed = await place({ imageScaleMode: 'FIT' }, width, height)
  expect(placed).toEqual({ scaleX: scale, scaleY: scale, x, y })
})

test('FILL covers the layer and centers what is cut off', async () => {
  expect(await place({}, 60, 60)).toEqual({ scaleX: 2, scaleY: 2, x: 0, y: -20 })
})

test('a tile keeps the size of its image, times its scale', async () => {
  const none = { x: 0, y: 0 }
  expect(await place({ imageScaleMode: 'TILE' }, 24, 16)).toEqual({ scaleX: 1, scaleY: 1, ...none })
  // Only a cropped image uses the transform, as in Figma.
  const imageTransform = { m00: 3, m01: 0, m02: 0, m10: 0, m11: 3, m12: 0 }
  const half = await place({ imageScaleMode: 'TILE', scale: 0.5, imageTransform }, 40, 40)
  expect(half).toEqual({ scaleX: 0.5, scaleY: 0.5, ...none })
})

test('CROP shows the part of the image its transform picks', async () => {
  const imageTransform = { m00: 0.5, m01: 0, m02: 0.25, m10: 0, m11: 0.5, m12: 0.25 }
  const placed = await place({ imageScaleMode: 'CROP', imageTransform }, 60, 40)
  expect(placed).toEqual({ scaleX: 4, scaleY: 4, x: -60, y: -40 })
})
