import { fromUint8Array } from 'js-base64'

import {
  hasImageFilters,
  imageFilterMatrix,
  type Fill,
  type SceneNode,
  type Size
} from '@kalka/scene-graph'
import { invertGradientTransform } from '@kalka/scene-graph/gradient'
import { imageTileSize } from '@kalka/scene-graph/images'

import type { SVGDrawing } from '#core/io/formats/svg/drawing'
import { svg, type SVGAttrs, type SVGNode } from '#core/io/formats/svg/node'
import { round } from '#core/io/formats/svg/paths'

/** Image types by the two bytes their files start with; anything else is called a PNG. */
const SIGNATURES: ReadonlyArray<readonly [number, number, string]> = [
  [0xff, 0xd8, 'image/jpeg'],
  [0x52, 0x49, 'image/webp']
]

function dataURL(image: Uint8Array): string {
  const known = SIGNATURES.find(([first, second]) => image[0] === first && image[1] === second)
  return `data:${known?.[2] ?? 'image/png'};base64,${fromUint8Array(image)}`
}

/** Adds the paint's exposure, contrast, and such as the color matrix the canvas draws with. */
function adjustments(fill: Fill, drawing: SVGDrawing): string | undefined {
  if (!hasImageFilters(fill.filters)) return undefined
  return drawing.define(
    svg(
      'filter',
      { id: drawing.nextId('adj'), 'color-interpolation-filters': 'sRGB' },
      svg('feColorMatrix', { type: 'matrix', values: imageFilterMatrix(fill.filters).join(' ') })
    )
  )
}

/**
 * What moves an image drawn over the whole layer to show the part a crop keeps. The paint's
 * transform goes from the layer's unit box to the image's, so this is its inverse, in pixels.
 */
function cropTransform(fill: Fill, { width, height }: SceneNode): string | undefined {
  const crop = fill.imageScaleMode === 'CROP' ? fill.imageTransform : undefined
  if (!crop || width === 0 || height === 0) return undefined
  if (crop.m00 * crop.m11 - crop.m01 * crop.m10 === 0) return undefined
  const { m00, m01, m02, m10, m11, m12 } = invertGradientTransform(crop)
  const linear = [m00, (m10 * height) / width, (m01 * width) / height, m11]
  const moved = [m02 * width, m12 * height]
  const values = [...linear.map((value) => round(value, 6)), ...moved.map((value) => round(value))]
  return `matrix(${values.join(' ')})`
}

/** An image paint's server: the image repeated at its tile size, or once over the layer. */
export function imageServer(fill: Fill, node: SceneNode, drawing: SVGDrawing): SVGNode | null {
  const image = fill.imageHash ? drawing.graph.images.get(fill.imageHash) : undefined
  if (!image) return null
  const picture = {
    href: dataURL(image),
    opacity: fill.opacity < 1 ? round(fill.opacity) : undefined,
    filter: adjustments(fill, drawing)
  }
  const server = (size: Size, placed: SVGAttrs) =>
    svg(
      'pattern',
      { id: drawing.nextId('img'), patternUnits: 'userSpaceOnUse', ...size },
      svg('image', { ...size, ...picture, ...placed })
    )

  const tile = fill.imageScaleMode === 'TILE' ? imageTileSize(fill, image) : null
  if (tile) return server({ width: round(tile.width), height: round(tile.height) }, {})
  const layer = { width: round(node.width), height: round(node.height) }
  const transform = cropTransform(fill, node)
  if (transform) return server(layer, { preserveAspectRatio: 'none', transform })
  const fit = fill.imageScaleMode === 'FIT' ? 'meet' : 'slice'
  return server(layer, { preserveAspectRatio: `xMidYMid ${fit}` })
}
