import { expect, test } from 'bun:test'

import {
  keptThumbnail,
  THUMBNAIL_MAX_PIXELS,
  thumbnailRoom
} from '#vue/canvas/dom-scene/thumbnails'

/** A document whose canvases remember what is drawn into them. */
function canvasDocument() {
  const drawn: { width: number; height: number }[] = []
  const createElement = () => ({
    width: 300,
    height: 150,
    getContext: () => ({
      drawImage: (_: unknown, _x: number, _y: number, width: number, height: number) => {
        drawn.push({ width, height })
      }
    })
  })
  const owner = Reflect.get<object, string>({ owner: { createElement } }, 'owner') as Document
  return { owner, drawn }
}

test('a page of few artboards keeps its thumbnails whole, one of thousands takes them down', () => {
  expect(thumbnailRoom(10)).toBeGreaterThan(384 * 384)
  expect(thumbnailRoom(5000)).toBe(THUMBNAIL_MAX_PIXELS)
})

test('a thumbnail holds its pixels once, within its room, at the scale it then has', () => {
  const { owner, drawn } = canvasDocument()
  let closed = 0
  const bitmap: ImageBitmap = { width: 384, height: 240, close: () => closed++ }
  const taken = { content: 3, kept: true, scale: 0.3 }

  const whole = keptThumbnail(taken, bitmap, 384 * 384, owner)
  expect(whole).toMatchObject({ ...taken, canvas: { width: 384, height: 240 } })

  const small = keptThumbnail(taken, bitmap, 96 * 60, owner)
  expect(small.canvas).toMatchObject({ width: 96, height: 60 })
  expect(small.scale).toBeCloseTo(0.075)
  expect(drawn).toEqual([
    { width: 384, height: 240 },
    { width: 96, height: 60 }
  ])
  expect(closed).toBe(2)
})
