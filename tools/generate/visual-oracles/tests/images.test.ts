import { expect, test } from 'bun:test'

import { areaOf, pixelDistance } from '#visual/images'

const WHITE = [255, 255, 255] as const

test('counts the pixels above each level by their widest channel gap', () => {
  const expected = new Uint8Array([0, 0, 0, 255, 100, 100, 100, 255])
  const actual = new Uint8Array([0, 0, 0, 255, 100, 130, 106, 255])
  expect(pixelDistance(expected, actual, WHITE)).toEqual({
    mean: 18,
    above: { 5: 50, 10: 50, 20: 50, 40: 0, 80: 0 }
  })
})

test('sees through transparent pixels to the background', () => {
  const clear = new Uint8Array([10, 20, 30, 0])
  const white = new Uint8Array([255, 255, 255, 255])
  expect(pixelDistance(clear, white, WHITE).mean).toBe(0)
  expect(pixelDistance(clear, white, [0, 0, 0]).above[80]).toBe(100)
})

test('reads the area of an ImageMagick size', () => {
  expect(areaOf('120x50')).toBe(6000)
})
