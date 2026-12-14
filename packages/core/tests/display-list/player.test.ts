import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import {
  DISPLAY_LIST_VERSION,
  DisplayResources,
  drawDisplayList,
  fitted,
  matchFontWeight,
  type DisplayList,
  type DisplayOp
} from '#core/display-list'
import { initCanvasKit } from '#core/io/formats/raster'

setDefaultTimeout(60_000)

function listOf(ops: DisplayOp[]): DisplayList {
  return {
    version: DISPLAY_LIST_VERSION,
    width: 20,
    height: 20,
    ops,
    fonts: [],
    images: [],
    unsupported: []
  }
}

/** Draws a list on a 20 by 20 transparent canvas and reads a pixel back as RGBA bytes. */
async function pixelsOf(list: DisplayList, snapScale = 1) {
  const ck = await initCanvasKit()
  const surface = ck.MakeSurface(20, 20)
  if (!surface) throw new Error('no surface')
  const resources = new DisplayResources(ck)
  const canvas = surface.getCanvas()
  canvas.clear(ck.TRANSPARENT)
  const result = drawDisplayList(ck, canvas, list, resources, { snapScale })
  const image = surface.makeImageSnapshot()
  const data = image.readPixels(0, 0, {
    width: 20,
    height: 20,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB
  })
  image.delete()
  surface.delete()
  resources.delete()
  if (!(data instanceof Uint8Array)) throw new Error('no pixels')
  return {
    result,
    at: (x: number, y: number) => Array.from(data.subarray((y * 20 + x) * 4, (y * 20 + x) * 4 + 4))
  }
}

describe('drawDisplayList', () => {
  test('fills a box and leaves the rest untouched', async () => {
    const { at } = await pixelsOf(
      listOf([{ op: 'fill', rect: [5, 5, 10, 10], paint: [1, 0, 0, 1] }])
    )
    expect(at(10, 10)).toEqual([255, 0, 0, 255])
    expect(at(2, 2)).toEqual([0, 0, 0, 0])
  })

  test('snaps box edges to device pixels as the browser does', async () => {
    const { at } = await pixelsOf(
      listOf([{ op: 'fill', rect: [4.6, 4.6, 10, 10], paint: [0, 0, 1, 1] }])
    )
    expect(at(4, 4)).toEqual([0, 0, 0, 0])
    expect(at(5, 5)).toEqual([0, 0, 255, 255])
    expect(at(14, 14)).toEqual([0, 0, 255, 255])
    expect(at(15, 15)).toEqual([0, 0, 0, 0])
  })

  test('clips up to the matching restore, and fades a group as one', async () => {
    const { at } = await pixelsOf(
      listOf([
        { op: 'clip', rect: [0, 0, 10, 20] },
        { op: 'fill', rect: [0, 0, 20, 20], paint: [0, 1, 0, 1] },
        { op: 'restore' },
        { op: 'group', opacity: 0.5 },
        { op: 'fill', rect: [10, 0, 10, 10], paint: [1, 0, 0, 1] },
        { op: 'fill', rect: [10, 0, 10, 10], paint: [1, 0, 0, 1] },
        { op: 'restore' }
      ])
    )
    expect(at(5, 15)).toEqual([0, 255, 0, 255])
    expect(at(15, 15)).toEqual([0, 0, 0, 0])
    // Two opaque fills faded together stay half see-through; faded each, they would not.
    expect(at(15, 5)[3]).toBeGreaterThan(120)
    expect(at(15, 5)[3]).toBeLessThan(135)
  })

  test('draws a ring only between its boxes', async () => {
    const { at } = await pixelsOf(
      listOf([{ op: 'ring', outer: [2, 2, 16, 16], inner: [4, 4, 12, 12], color: [0, 0, 0, 1] }])
    )
    expect(at(3, 10)).toEqual([0, 0, 0, 255])
    expect(at(10, 10)).toEqual([0, 0, 0, 0])
  })

  test('keeps every side of a border thinner than a device pixel', async () => {
    const { at } = await pixelsOf(
      listOf([
        { op: 'ring', outer: [2, 2, 16, 16], inner: [2.3, 2.3, 15.4, 15.4], color: [0, 0, 0, 1] }
      ])
    )
    for (const [x, y] of [
      [2, 10],
      [17, 10],
      [10, 2],
      [10, 17]
    ]) {
      expect(at(x, y)).toEqual([0, 0, 0, 255])
    }
    expect(at(10, 10)).toEqual([0, 0, 0, 0])
  })

  test('reports a font it has no file for instead of drawing other glyphs', async () => {
    const list = listOf([
      {
        op: 'text',
        x: 0,
        top: 0,
        width: 10,
        height: 12,
        text: 'Hi',
        font: 0,
        size: 10,
        color: [0, 0, 0, 1]
      }
    ])
    list.fonts.push({ families: ['Nowhere Sans'], weight: 400, italic: false })
    const { result, at } = await pixelsOf(list)
    expect(result.missing).toEqual(['font:Nowhere Sans'])
    expect(at(3, 6)).toEqual([0, 0, 0, 0])
  })
})

test('draws a variable font at the weight its style asks for', async () => {
  const ck = await initCanvasKit()
  const file = await Bun.file(
    new URL(import.meta.resolve('@fontsource-variable/geist/files/geist-latin-wght-normal.woff2'))
  ).arrayBuffer()
  /** How much ink a line of the font leaves at a weight, with what the replay lacked. */
  function inkAt(weight: number) {
    const surface = ck.MakeSurface(120, 40)
    if (!surface) throw new Error('no surface')
    const resources = new DisplayResources(ck)
    expect(
      resources.addFont({ family: 'Geist', weight: [100, 900], italic: false, data: file })
    ).toBe(true)
    const list: DisplayList = {
      ...listOf([
        {
          op: 'text',
          x: 4,
          top: 4,
          width: 100,
          height: 30,
          text: 'Hmm',
          font: 0,
          size: 28,
          color: [0, 0, 0, 1]
        }
      ]),
      width: 120,
      height: 40,
      fonts: [{ families: ['Geist'], weight, italic: false }]
    }
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    const result = drawDisplayList(ck, canvas, list, resources, { snapScale: 1 })
    const image = surface.makeImageSnapshot()
    const data = image.readPixels(0, 0, {
      width: 120,
      height: 40,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB
    })
    image.delete()
    surface.delete()
    resources.delete()
    if (!(data instanceof Uint8Array)) throw new Error('no pixels')
    let ink = 0
    for (let index = 3; index < data.length; index += 4) ink += data[index]
    return { ink, missing: result.missing }
  }
  const thin = inkAt(100)
  const black = inkAt(900)
  expect(thin.missing).toEqual([])
  expect(black.missing).toEqual([])
  expect(thin.ink).toBeGreaterThan(0)
  // The same file, drawn heavier: a replay at the file's default weight would give both the same.
  expect(black.ink).toBeGreaterThan(thin.ink * 1.5)
})

test('matches a weight as CSS does', () => {
  const faces = [{ weight: 300 }, { weight: 400 }, { weight: 700 }]
  expect(matchFontWeight(faces, 400)?.weight).toBe(400)
  expect(matchFontWeight(faces, 500)?.weight).toBe(400)
  expect(matchFontWeight(faces, 600)?.weight).toBe(700)
  expect(matchFontWeight(faces, 200)?.weight).toBe(300)
  expect(matchFontWeight([{ weight: 300 }, { weight: 500 }], 400)?.weight).toBe(500)
})

test('sizes an image in its box as object-fit does', () => {
  expect(fitted('fill', 100, 50, 40, 40)).toEqual([40, 40])
  expect(fitted('contain', 100, 50, 40, 40)).toEqual([40, 20])
  expect(fitted('cover', 100, 50, 40, 40)).toEqual([80, 40])
  expect(fitted('none', 100, 50, 40, 40)).toEqual([100, 50])
  expect(fitted('scale-down', 10, 5, 40, 40)).toEqual([10, 5])
})

test('forgetting an image releases the native handle and allows reloading the same source', async () => {
  const ck = await initCanvasKit()
  const resources = new DisplayResources(ck)
  const surface = ck.MakeSurface(10, 10)
  if (!surface) throw new Error('no surface')
  const snapshot = surface.makeImageSnapshot()
  try {
    const bytes = snapshot.encodeToBytes()
    if (!bytes) throw new Error('no image')
    expect(resources.addImage('picture', bytes)).toBe(true)
    const loaded = resources.image('picture')
    resources.forgetImage('picture')
    expect(loaded?.isDeleted()).toBe(true)
    expect(resources.hasImage('picture')).toBe(false)
    expect(resources.addImage('picture', bytes)).toBe(true)
  } finally {
    snapshot.delete()
    surface.delete()
    resources.delete()
  }
})

test('refuses a font file it cannot read', async () => {
  const ck = await initCanvasKit()
  const resources = new DisplayResources(ck)
  const file = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer
  expect(resources.addFont({ family: 'Broken', weight: 400, italic: false, data: file })).toBe(
    false
  )
  resources.delete()
})
