import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { expectDefined } from '#cli-tests/helpers/assert'
import { canRender } from '#cli-tests/helpers/render-host'

import { initCanvasKit } from '@kalka/core/io'
import { type Fill, SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { electronRenderContext } from '#cli/render/electron'

setDefaultTimeout(60_000)

const solid = (r: number, g = r, b = r): Fill => ({
  type: 'SOLID',
  color: { r, g, b, a: 1 },
  opacity: 1,
  visible: true
})
const RED = solid(1, 0, 0)

/** What an export draws: one frame, 40 by 20 unless its look says otherwise. */
function frame(look: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const { id } = graph.createNode('FRAME', pageId, { width: 40, height: 20, ...look })
  return { graph, pageId, nodeIds: [id] }
}

/** Draws a frame as a PNG, and reads its pixels back as [red, green, blue, alpha]. */
async function draw(content: ReturnType<typeof frame>, scale = 1) {
  const { rasterize } = electronRenderContext()
  const png = expectDefined(await rasterize?.({ ...content, scale, format: 'PNG' }), 'PNG')
  const ck = await initCanvasKit()
  const image = expectDefined(ck.MakeImageFromEncoded(png), 'readable PNG')
  const size = { width: image.width(), height: image.height() }
  const pixels = image.readPixels(0, 0, {
    ...size,
    alphaType: ck.AlphaType.Unpremul,
    colorType: ck.ColorType.RGBA_8888,
    colorSpace: ck.ColorSpace.SRGB
  })
  image.delete()
  const at = (x: number, y: number) => {
    const start = (y * size.width + x) * 4
    return Array.from(expectDefined(pixels, 'pixels').subarray(start, start + 4))
  }
  return { size, at }
}

describe.skipIf(!canRender)('Chromium draws for the CLI', () => {
  test('an image at the scale of the export', async () => {
    const { size } = await draw(frame({ width: 120, height: 60, fills: [RED] }), 2)
    expect(size).toEqual({ width: 240, height: 120 })
  })

  test('an image filled to its far corner at 3x, every time', async () => {
    const hero = frame({ width: 1200, height: 700, clipsContent: true, fills: [solid(1, 0.4, 1)] })
    // A wide blur takes long to draw at 3x: a picture taken too soon is the page before scaling.
    const blur = {
      type: 'LAYER_BLUR' as const,
      color: { r: 0, g: 0, b: 0, a: 0 },
      offset: { x: 0, y: 0 },
      radius: 200,
      spread: 0,
      visible: true
    }
    const glow = { width: 300, height: 300, fills: [solid(0.2, 0.4, 0.9)], effects: [blur] }
    for (const x of [100, 800]) hero.graph.createNode('ELLIPSE', hero.nodeIds[0], { x, ...glow })
    for (let round = 0; round < 4; round++) {
      const { size, at } = await draw(hero, 3)
      // The frame's own green at its last pixel, not the empty image around a small one.
      expect(at(size.width - 1, size.height - 1)[1]).toBeCloseTo(102, -1)
    }
  }, 120_000)

  test('nothing where the layers draw nothing', async () => {
    const bare = frame()
    const half = { x: 20, width: 20, height: 20, fills: [RED] }
    bare.graph.createNode('RECTANGLE', bare.nodeIds[0], half)
    const { at } = await draw(bare)
    expect([at(5, 10)[3], at(30, 10)[3]]).toEqual([0, 255])
  })

  test('the shadow that reaches out of a layer, and the layer in its place', async () => {
    const shadow = {
      type: 'DROP_SHADOW' as const,
      color: { r: 0, g: 0, b: 0, a: 1 },
      offset: { x: -10, y: -10 },
      radius: 0,
      spread: 0,
      visible: true
    }
    const { size, at } = await draw(frame({ fills: [RED], effects: [shadow] }))
    expect(size).toEqual({ width: 50, height: 30 })
    // Black where the shadow starts, red where the frame does.
    expect(at(2, 2)).toEqual([0, 0, 0, 255])
    expect(at(45, 25)).toEqual([255, 0, 0, 255])
  })

  test('a quarter of the colour of a quarter-pixel stroke, as Figma does', async () => {
    const strokes = [{ ...solid(0), weight: 0.25, align: 'INSIDE' as const }]
    const { at } = await draw(frame({ fills: [solid(1)], strokes, strokeWeight: 0.25 }))
    const [red] = at(20, 0)
    expect(red).toBeGreaterThan(160)
    expect(red).toBeLessThan(220)
  })

  test('a PDF', async () => {
    const pdf = await electronRenderContext().printPDF?.(frame({ fills: [RED] }))
    expect(new TextDecoder().decode(pdf?.slice(0, 5))).toBe('%PDF-')
  })
})
