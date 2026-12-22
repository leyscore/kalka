import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { SceneNode, TextPathData } from '@kalka/scene-graph'
import { transformGeometryPaths } from '@kalka/scene-graph/copy'
import { geometryBlobBounds } from '@kalka/scene-graph/geometry'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { decodeVectorNetworkBlob, type StyleOverride } from '../vector/network'

/** How far a glyph may reach from the point it stands on, in font sizes. */
const GLYPH_REACH = { left: 0.25, top: 1, right: 1, bottom: 0.35 }

/** Pixels left between the drawing and a side moved to hold it. */
const MARGIN = 1

/** The path a text is set on, or null for other layers and for a path that cannot be read. */
export function savedTextPath(nc: NodeChange, blobs: Uint8Array[]): TextPathData | null {
  if (nc.type !== 'TEXT_PATH') return null
  const { vectorNetworkBlob, normalizedSize, styleOverrideTable } = (nc.vectorData ?? {}) as {
    vectorNetworkBlob?: number
    normalizedSize?: Vector
    styleOverrideTable?: StyleOverride[]
  }
  if (vectorNetworkBlob === undefined || !normalizedSize) return null
  const { x, y } = normalizedSize
  if (x <= 0 || y <= 0) return null
  const start = (nc.textPathStart ?? {}) as { tValue?: number; forward?: boolean }
  try {
    const network = decodeVectorNetworkBlob(blobs[vectorNetworkBlob], styleOverrideTable)
    const { tValue = 0, forward = true } = start
    return { network, normalizedSize: { x, y }, tValue, forward }
  } catch {
    return null
  }
}

/** How far the drawn text reaches out of its box, on each side. */
function overflow(layer: Partial<SceneNode>, width: number, height: number) {
  const outlines = [...(layer.fillGeometry ?? []), ...(layer.strokeGeometry ?? [])]
  const drawn = outlines.length > 0 ? geometryBlobBounds(outlines) : null
  const box = drawn ?? { x: 0, y: 0, width, height }
  let [left, top, right, bottom] = [box.x, box.y, box.x + box.width, box.y + box.height]
  for (const { x, y, fontSize } of layer.derivedTextGlyphs ?? []) {
    const size = fontSize || 0
    left = Math.min(left, x - size * GLYPH_REACH.left)
    top = Math.min(top, y - size * GLYPH_REACH.top)
    right = Math.max(right, x + size * GLYPH_REACH.right)
    bottom = Math.max(bottom, y + size * GLYPH_REACH.bottom)
  }
  const past = (distance: number) => (distance > 0 ? distance + MARGIN : 0)
  return {
    left: past(-left),
    top: past(-top),
    right: past(right - width),
    bottom: past(bottom - height)
  }
}

/**
 * Sets a text on its path, in a box that holds all of it. Figma's box can be tighter than the
 * letters, which its own canvas draws whole; here a parent that clips its content goes by the
 * box, and would cut them. The box grows and what is drawn in it moves the other way, so nothing
 * changes place on the page.
 *
 * The path is laid out in the box it had before, which is kept as `textPathBox`. A file Kalka
 * wrote gives that box itself, as `savedBox`, since resizing the text may have changed it.
 */
export function setTextOnPath(
  layer: Partial<SceneNode>,
  path: TextPathData,
  savedBox: Rect | null
): void {
  const { x = 0, y = 0, width = 0, height = 0 } = layer
  const { left, top, right, bottom } = overflow(layer, width, height)
  const box = savedBox ?? { x: 0, y: 0, width, height }
  layer.textPathData = path
  layer.textPathBox = { ...box, x: box.x + left, y: box.y + top }
  layer.x = x - left
  layer.y = y - top
  layer.width = width + left + right
  layer.height = height + top + bottom
  if (left === 0 && top === 0) return

  for (const field of ['fillGeometry', 'strokeGeometry'] as const)
    layer[field] = transformGeometryPaths(layer[field] ?? [], 1, 0, 0, 1, left, top)
  const glyphs = layer.derivedTextGlyphs?.map((glyph) => ({
    ...glyph,
    x: glyph.x + left,
    y: glyph.y + top
  }))
  layer.derivedTextGlyphs = glyphs ?? null
}
