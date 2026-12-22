import { round } from 'es-toolkit/math'
import { fromUint8Array } from 'js-base64'
import pixelmatch from 'pixelmatch'
import * as v from 'valibot'

import type { Rect } from '@kalka/scene-graph/primitives'

import type { FigmaAPI } from '#core/figma-api'
import { computeContentBounds, type RGBAImage } from '#core/io/formats/raster'
import { findPageId } from '#core/io/subgraph'
import { nodeComparisonInput, toolNumber } from '#core/tools/input'
import { defineTool } from '#core/tools/schema'
import { boundedRasterScale, rasterScaleInputs } from '#core/tools/vector/export'

import { messageOf } from './check'

type Bounds = NonNullable<ReturnType<typeof computeContentBounds>>

/** What pixelmatch paints a changed pixel, over a faded grayscale copy of the source. */
const CHANGED: [number, number, number] = [255, 0, 0]
/** The same colour, opaque, as one number of an image read four bytes at a time. */
const [CHANGED_PIXEL] = new Uint32Array(Uint8Array.of(...CHANGED, 255).buffer)

async function renderLayer(figma: FigmaAPI, id: string, scale: number): Promise<RGBAImage> {
  const pageId = findPageId(figma.graph, id)
  if (!pageId) throw new Error(`Node "${id}" has no visible content`)
  const png = await figma.exportImage?.([id], { scale, format: 'PNG', pageId })
  const image = png && figma.rasterCodec?.decode(png)
  if (!image) throw new Error(`Node "${id}" could not be rendered`)
  return image
}

/** The pixels on a transparent canvas of the given size, so renders of two sizes compare. */
function onCanvas({ data, ...image }: RGBAImage, width: number, height: number): Uint8Array {
  if (image.width === width && image.height === height) return data
  const canvas = new Uint8Array(width * height * 4)
  const stride = image.width * 4
  for (let row = 0; row < image.height; row++)
    canvas.set(data.subarray(row * stride, (row + 1) * stride), row * width * 4)
  return canvas
}

/** The box around the changed pixels of a painted comparison, or null when there are none. */
function changedBox(painted: Uint8Array, width: number): Bounds | null {
  const pixels = new Uint32Array(painted.buffer, painted.byteOffset, painted.byteLength / 4)
  const box = { minX: width, minY: 0, maxX: 0, maxY: 0 }
  let found = false
  for (
    let at = pixels.indexOf(CHANGED_PIXEL);
    at >= 0;
    at = pixels.indexOf(CHANGED_PIXEL, at + 1)
  ) {
    const x = at % width
    const y = (at - x) / width
    if (!found) box.minY = y
    found = true
    box.minX = Math.min(box.minX, x)
    box.maxX = Math.max(box.maxX, x + 1)
    box.maxY = y + 1
  }
  return found ? box : null
}

const thresholdInput = v.pipe(
  v.number(),
  v.minValue(0),
  v.maxValue(1),
  v.description('Per-pixel color tolerance from 0 to 1; smaller is stricter (default: 0.1)')
)

/** A pixel comparison of two layers; its image shows the changes over the first. */
export interface VisualDiff {
  mimeType: 'image/png'
  base64: string
  byteLength: number
  width: number
  height: number
  scale: number
  changedPixels: number
  totalPixels: number
  changedRatio: number
  /** The changed region in the first layer's coordinates, or `null` without changes. */
  changedBounds: Rect | null
  sizeChanged: boolean
}

export const diffVisual = defineTool({
  name: 'diff_visual',
  description:
    'Pixel diff between two rendered nodes. Returns a PNG with changed pixels in red over a faded copy of the source, the changed pixel ratio, and the changed region in source-node coordinates. Use it to confirm an edit only touched the intended area.',
  output: 'file',
  execution: { kind: 'async', mutation: 'none' },
  input: v.strictObject({
    ...nodeComparisonInput.entries,
    ...rasterScaleInputs,
    threshold: v.optional(toolNumber(thresholdInput), 0.1)
  }),
  execute: async (figma, { from, to, scale: wantedScale, maxEdge, threshold }) => {
    const { graph, rasterCodec } = figma
    if (!figma.exportImage || !rasterCodec)
      return { error: 'Visual diff is not available in this environment' }
    const missing = [from, to].find((id) => !graph.hasNode(id))
    if (missing !== undefined) return { error: `Node "${missing}" not found` }

    const [bounds, otherBounds] = [from, to].map((id) => computeContentBounds(graph, [id]))
    // One scale for both sides, so equal designs produce equal pixels.
    const scale =
      bounds && otherBounds
        ? boundedRasterScale(
            Math.max(bounds.maxX - bounds.minX, otherBounds.maxX - otherBounds.minX),
            Math.max(bounds.maxY - bounds.minY, otherBounds.maxY - otherBounds.minY),
            wantedScale,
            maxEdge
          )
        : 0
    if (!bounds || scale <= 0) return { error: 'Both nodes need visible content to compare' }

    let before: RGBAImage
    let after: RGBAImage
    try {
      before = await renderLayer(figma, from, scale)
      after = await renderLayer(figma, to, scale)
    } catch (error) {
      return { error: messageOf(error) }
    }

    const width = Math.max(before.width, after.width)
    const height = Math.max(before.height, after.height)
    const painted = new Uint8Array(width * height * 4)
    const sides = [onCanvas(before, width, height), onCanvas(after, width, height)] as const
    const paint = { threshold, diffColor: CHANGED }
    const changedPixels = pixelmatch(...sides, painted, width, height, paint)
    const png = rasterCodec.encodePNG({ width, height, data: painted })
    if (!png) return { error: 'Visual diff image could not be encoded' }

    const totalPixels = width * height
    const box = changedBox(painted, width)
    const origin = graph.getAbsolutePosition(from)
    const comparison: VisualDiff = {
      mimeType: 'image/png',
      base64: fromUint8Array(png),
      byteLength: png.length,
      width,
      height,
      scale,
      changedPixels,
      totalPixels,
      changedRatio: totalPixels > 0 ? round(changedPixels / totalPixels, 4) : 0,
      changedBounds: box && {
        x: round(bounds.minX - origin.x + box.minX / scale, 2),
        y: round(bounds.minY - origin.y + box.minY / scale, 2),
        width: round((box.maxX - box.minX) / scale, 2),
        height: round((box.maxY - box.minY) / scale, 2)
      },
      sizeChanged: before.width !== after.width || before.height !== after.height
    }
    return comparison
  }
})
