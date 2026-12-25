import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import {
  createCanvasKitRasterCodec,
  headlessRenderNodes,
  initCanvasKit,
  renderNodesToImage,
  type RGBAImage
} from '#core/io/formats/raster'
import { findPageId } from '#core/io/subgraph'
import type { IOContext } from '#core/io/types'

/** The size that social networks and messengers show the picture of a link at. */
export const SHARE_SIZE = { width: 1200, height: 630 }

/** A part of an image, or the image with empty room around it where the part goes past its edges. */
function framed(image: RGBAImage, { width, height }: Size, x: number, y: number): RGBAImage {
  const data = new Uint8Array(width * height * 4)
  const left = Math.max(0, -x)
  const right = Math.min(width, image.width - x)
  if (right <= left) return { width, height, data }
  for (let row = Math.max(0, -y); row < Math.min(height, image.height - y); row++) {
    const from = ((row + y) * image.width + left + x) * 4
    data.set(image.data.subarray(from, from + (right - left) * 4), (row * width + left) * 4)
  }
  return { width, height, data }
}

/** Draws a layer at a scale and puts it in a frame, from its middle or from its top. */
async function pictureOf(
  graph: SceneGraph,
  layer: SceneNode,
  { size, scale, isFromTop }: { size: Size; scale: number; isFromTop: boolean },
  { canvasKit, renderer, rasterize }: IOContext
): Promise<Uint8Array | null> {
  const pageId = findPageId(graph, layer.id)
  if (!pageId || !Number.isFinite(scale) || scale <= 0) return null
  const layers = { graph, pageId, nodeIds: [layer.id] }
  const image = { scale, format: 'PNG' as const }
  // A long page is not drawn down to its end for the top of it.
  const cut = { ...image, tallest: isFromTop ? size.height : undefined }
  const drawn =
    (await rasterize?.({ ...layers, ...image })) ??
    (renderer ? renderNodesToImage(renderer, layers, cut) : await headlessRenderNodes(layers, cut))
  const codec = createCanvasKitRasterCodec(canvasKit ?? (await initCanvasKit()))
  const pixels = drawn && codec.decode(drawn)
  if (!pixels) return null
  const x = Math.round((pixels.width - size.width) / 2)
  const y = isFromTop ? 0 : Math.round((pixels.height - size.height) / 2)
  return codec.encodePNG(framed(pixels, size, x, y))
}

/**
 * The picture that goes with a link: a layer made for it, over all of the frame, or else the top
 * of the page, as someone who opens it finds it.
 */
export function sharePicture(
  graph: SceneGraph,
  layer: SceneNode,
  isMadeForIt: boolean,
  context: IOContext
): Promise<Uint8Array | null> {
  const [across, down] = [SHARE_SIZE.width / layer.width, SHARE_SIZE.height / layer.height]
  const picture = {
    size: SHARE_SIZE,
    scale: Math.max(across, down),
    isFromTop: !isMadeForIt
  }
  return pictureOf(graph, layer, picture, context)
}

/** A layer as a square icon, whole. */
export function iconPicture(
  graph: SceneGraph,
  layer: SceneNode,
  side: number,
  context: IOContext
): Promise<Uint8Array | null> {
  const picture = {
    size: { width: side, height: side },
    scale: side / Math.max(layer.width, layer.height),
    isFromTop: false
  }
  return pictureOf(graph, layer, picture, context)
}
