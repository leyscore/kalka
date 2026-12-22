import { beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import type { CanvasKit } from 'canvaskit-wasm'

import { initCanvasKit } from '@kalka/core/io'
import { preprocessForVectorize } from '@kalka/core/vector'
import type { Size } from '@kalka/scene-graph/primitives'

let ck: CanvasKit

beforeAll(async () => {
  ck = await initCanvasKit()
})

function fixture(name: string) {
  return Bun.file(`tests/fixtures/vectorize/${name}.png`).bytes()
}

/** A PNG with an opaque left half and nothing on its right. */
function halfPNG({ width, height }: Size): Uint8Array {
  const surface = expectDefined(ck.MakeSurface(width, height), 'surface')
  const canvas = surface.getCanvas()
  canvas.clear(ck.TRANSPARENT)
  const paint = new ck.Paint()
  paint.setColor(ck.RED)
  canvas.drawRect(ck.XYWHRect(0, 0, width / 2, height), paint)
  const image = surface.makeImageSnapshot()
  const bytes = expectDefined(image.encodeToBytes(), 'PNG')
  for (const drawn of [image, paint, surface]) drawn.delete()
  return bytes
}

/** The size of a PNG, and its alpha at a place given as fractions of it. */
function decoded(bytes: Uint8Array) {
  const image = expectDefined(ck.MakeImageFromEncoded(bytes), 'image')
  const [width, height] = [image.width(), image.height()]
  const pixels = image.readPixels(0, 0, {
    width,
    height,
    alphaType: ck.AlphaType.Unpremul,
    colorType: ck.ColorType.RGBA_8888,
    colorSpace: ck.ColorSpace.SRGB
  })
  image.delete()
  const alphas = expectDefined(pixels, 'pixels').filter((_, index) => index % 4 === 3)
  const alphaAt = (x: number, y: number) =>
    alphas[Math.floor(y * height) * width + Math.floor(x * width)]
  return { width, height, alphas, alphaAt }
}

function prepared(bytes: Uint8Array) {
  return expectDefined(
    preprocessForVectorize(bytes, () => ck),
    'prepared image'
  )
}

describe('an image made ready for tracing', () => {
  test.each<[string, Size, Size]>([
    ['keeps a size that traces well', { width: 400, height: 300 }, { width: 400, height: 300 }],
    ['grows to 256 on its short side', { width: 100, height: 200 }, { width: 256, height: 512 }],
    ['shrinks to 4096 on its long side', { width: 5000, height: 500 }, { width: 4096, height: 410 }]
  ])('%s', (_, size, expected) => {
    const { pngBytes, ...sizes } = prepared(halfPNG(size))
    expect(sizes).toEqual({
      originalWidth: size.width,
      originalHeight: size.height,
      ...expected
    })
    expect(decoded(pngBytes)).toMatchObject(expected)
  })

  test('stays transparent where it was, once resized', () => {
    const { alphaAt } = decoded(prepared(halfPNG({ width: 128, height: 128 })).pngBytes)
    expect([alphaAt(0.25, 0.5), alphaAt(0.75, 0.5)]).toEqual([255, 0])
  })

  test('is refused when it is no image, or before there is anything to read it with', () => {
    expect(preprocessForVectorize(new Uint8Array(8), () => ck)).toBeNull()
    expect(preprocessForVectorize(halfPNG({ width: 300, height: 300 }), () => null)).toBeNull()
  })

  test.each([
    ['python_logo', { width: 905, height: 256 }, true],
    ['euro_shield', { width: 577, height: 721 }, true],
    ['pilot_avatar', { width: 412, height: 364 }, true],
    ['sander_test_01', { width: 417, height: 391 }, false]
  ])('from a real file: %s', async (name, size, hasTransparency) => {
    const { pngBytes } = prepared(await fixture(name))
    const { alphas, ...image } = decoded(pngBytes)
    expect(image).toMatchObject(size)
    expect(alphas.includes(0)).toBe(hasTransparency)
  })
})
