import { afterAll, beforeAll, expect, test } from 'bun:test'

import type { CanvasKit } from 'canvaskit-wasm'

import { drawOnCpu } from '#core/display-list/render/cpu'
import { initCanvasKit } from '#core/io/formats/raster'

const SIDE = 512
/** What a browser worker makes a bitmap with, which Bun has none of. */
const BROWSER = {
  ImageData: class {
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number
    ) {}
  },
  createImageBitmap: async (image: { data: Uint8ClampedArray }) => image.data.slice(0, 4)
}
const kept = new Map(
  Object.keys(BROWSER).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
)

beforeAll(() => {
  for (const [name, value] of Object.entries(BROWSER))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
})

afterAll(() => {
  for (const [name, descriptor] of kept) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else Reflect.deleteProperty(globalThis, name)
  }
})

function heapBytes(ck: CanvasKit): number {
  const probe = ck.Malloc(Uint8Array, 4)
  const { byteLength } = probe.toTypedArray().buffer
  ck.Free(probe)
  return byteLength
}

const drawRed = (ck: CanvasKit) =>
  drawOnCpu(ck, SIDE, SIDE, async (surface) => {
    surface.getCanvas().clear(ck.RED)
    return []
  })

test('a picture drawn on the CPU gives its pixels back once it is a bitmap', async () => {
  const ck = await initCanvasKit()
  const first = await drawRed(ck)
  expect(first).toEqual({ bitmap: new Uint8ClampedArray([255, 0, 0, 255]) as never, missing: [] })
  const before = heapBytes(ck)
  // A megabyte each: kept, they would more than double CanvasKit's memory.
  for (let drawn = 0; drawn < 300; drawn++) await drawRed(ck)
  expect(heapBytes(ck)).toBe(before)
})

test('a picture that lacks a font or an image has no bitmap', async () => {
  const ck = await initCanvasKit()
  const drawn = await drawOnCpu(ck, 8, 8, async () => ['Inter'])
  expect(drawn).toEqual({ bitmap: null, missing: ['Inter'] })
})
