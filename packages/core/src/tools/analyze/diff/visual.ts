import { round } from 'es-toolkit/math'
import pixelmatch from 'pixelmatch'
import * as v from 'valibot'

import type { Rect } from '@kalka/scene-graph/primitives'

import type { FigmaAPI } from '#core/figma-api'
import { computeContentBounds, type RGBAImage } from '#core/io/formats/raster'
import { findPageId } from '#core/io/subgraph'
import { nodeComparisonInput, number } from '#core/tools/input'
import { reportingAsync } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'
import {
  boundedRasterScale,
  rasterFile,
  rasterScaleInputs,
  type RasterFile,
  type RasterLimits
} from '#core/tools/vector/export'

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

/** A pixel comparison of two layers; its image shows the changes over the first. */
export interface VisualDiff extends RasterFile {
  changedPixels: number
  totalPixels: number
  changedRatio: number
  sizeChanged: boolean
  /** The changed region in the first layer's coordinates, or `null` without changes. */
  changedBounds: Rect | null
}

/** The scale to render both layers at, so equal designs give equal pixels; 0 if one is empty. */
function commonScale(boxes: Array<Bounds | null>, limits: RasterLimits): number {
  const drawn = boxes.filter((box) => box !== null)
  if (drawn.length < boxes.length) return 0
  const edges = drawn.flatMap(({ minX, minY, maxX, maxY }) => [maxX - minX, maxY - minY])
  return boundedRasterScale(Math.max(...edges), limits)
}

export const diffVisual = defineTool({
  name: 'diff_visual',
  description:
    'Compare how two layers look, pixel by pixel, for instance to see that an edit stayed in its area. Returns a PNG of the first layer, faded, with every difference in red, along with the share of pixels that differ and the region they are in, measured from the first layer.',
  execution: RUN.readAsync,
  output: 'file',
  input: v.strictObject({
    ...nodeComparisonInput.entries,
    ...rasterScaleInputs,
    threshold: v.optional(
      number('How different a pixel may be and still count as equal, from 0 to 1 (default: 0.1)', {
        min: 0,
        max: 1
      }),
      0.1
    )
  }),
  execute: async (figma, args) => {
    const { from, to, threshold } = args
    const { graph, rasterCodec } = figma
    if (!figma.exportImage || !rasterCodec)
      return { error: 'Visual diff is not available in this environment' }
    const missing = [from, to].find((id) => !graph.hasNode(id))
    if (missing !== undefined) return { error: `Node "${missing}" not found` }

    const boxes = [from, to].map((id) => computeContentBounds(graph, [id]))
    const scale = commonScale(boxes, args)
    const [bounds] = boxes
    if (!bounds || scale <= 0) return { error: 'Both nodes need visible content to compare' }

    const renders = await reportingAsync(async () => ({
      before: await renderLayer(figma, from, scale),
      after: await renderLayer(figma, to, scale)
    }))
    if ('error' in renders) return renders
    const { before, after } = renders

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
      ...rasterFile(png, { width, height, scale }),
      changedPixels,
      totalPixels,
      changedRatio: round(changedPixels / Math.max(1, totalPixels), 4),
      sizeChanged: before.width !== after.width || before.height !== after.height,
      changedBounds: box && {
        x: round(bounds.minX - origin.x + box.minX / scale, 2),
        y: round(bounds.minY - origin.y + box.minY / scale, 2),
        width: round((box.maxX - box.minX) / scale, 2),
        height: round((box.maxY - box.minY) / scale, 2)
      }
    }
    return comparison
  }
})
