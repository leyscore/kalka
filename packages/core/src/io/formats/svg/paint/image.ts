import { fromUint8Array } from 'js-base64'

import { hasImageFilters, imageFilterMatrix, type Fill, type SceneNode } from '@kalka/scene-graph'
import { imageTileSize } from '@kalka/scene-graph/images'

import type { SVGDrawing } from '#core/io/formats/svg/drawing'
import { svg, type SVGNode } from '#core/io/formats/svg/node'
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

/** An image paint's server: the image repeated at its tile size, or once over the layer. */
export function imageServer(fill: Fill, node: SceneNode, drawing: SVGDrawing): SVGNode | null {
  const image = fill.imageHash ? drawing.graph.images.get(fill.imageHash) : undefined
  if (!image) return null
  const id = drawing.nextId('img')
  const filter = adjustments(fill, drawing)
  const href = dataURL(image)

  const tile = fill.imageScaleMode === 'TILE' ? imageTileSize(fill, image) : null
  if (tile) {
    const size = { width: round(tile.width), height: round(tile.height) }
    return svg(
      'pattern',
      { id, patternUnits: 'userSpaceOnUse', ...size },
      svg('image', { href, ...size, filter })
    )
  }

  const { width, height } = node
  const fit = fill.imageScaleMode === 'FIT' ? 'meet' : 'slice'
  return svg(
    'pattern',
    { id, patternUnits: 'objectBoundingBox', width: 1, height: 1 },
    svg('image', { href, width, height, preserveAspectRatio: `xMidYMid ${fit}`, filter })
  )
}
