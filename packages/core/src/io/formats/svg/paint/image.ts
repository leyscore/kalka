import { fromUint8Array } from 'js-base64'

import {
  hasImageFilters,
  imageFilterMatrix,
  type Fill,
  type SceneNode,
  type Size
} from '@kalka/scene-graph'
import { cropTransform, imageTileSize } from '@kalka/scene-graph/images'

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

/** The transform of a cropped image drawn over the whole layer. */
function cropped(fill: Fill, node: SceneNode): string | undefined {
  const crop = cropTransform(fill, node)
  if (!crop) return undefined
  const linear = [crop.m00, crop.m10, crop.m01, crop.m11].map((value) => round(value, 6))
  return `matrix(${[...linear, round(crop.m02), round(crop.m12)].join(' ')})`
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
  const transform = cropped(fill, node)
  if (transform) return server(layer, { preserveAspectRatio: 'none', transform })
  const fit = fill.imageScaleMode === 'FIT' ? 'meet' : 'slice'
  return server(layer, { preserveAspectRatio: `xMidYMid ${fit}` })
}
