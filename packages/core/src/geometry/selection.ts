import type { SceneNode, Vector } from '@kalka/scene-graph'
import type { Rect } from '@kalka/scene-graph/primitives'

import { ROTATION_HANDLE_DISTANCE } from '#core/constants'
import { fitTextPathBoxToGlyphs, sampleTextPath } from '#core/text/path'

import type { SceneGeometry } from './scene'

/** The rotation handle and where its stalk leaves the box, in the layer's own axes. */
export interface RotationHandleLayout {
  edge: Vector
  handle: Vector
}

/**
 * The path that a text runs along, fitted to its letters, or null for any other layer. Drawing and
 * hit-testing both ask here, so that a handle is where it shows.
 */
export function selectionPath({ textPathData: data, textPathBox, derivedTextGlyphs }: SceneNode) {
  if (!data || !textPathBox) return null
  const box = fitTextPathBoxToGlyphs(data, textPathBox, derivedTextGlyphs) ?? textPathBox
  const sampled = sampleTextPath(data, box)
  return sampled && { data, box, sampled }
}

export function selectionHandleRect(node: SceneNode): Rect {
  const { width, height } = node
  return selectionPath(node)?.box ?? { x: 0, y: 0, width, height }
}

/** Puts the handle past the edge shown on top, as far on screen at every zoom. */
export function rotationHandleLayout(
  node: SceneNode,
  geometry: SceneGeometry,
  zoom: number,
  box: Rect = selectionHandleRect(node)
): RotationHandleLayout {
  // Upside down, the layer's own bottom edge shows on top; the size badge has the other one.
  const up = geometry.reflections(node).y
  const edge = { x: box.x + box.width / 2, y: up < 0 ? box.y + box.height : box.y }
  return { edge, handle: { x: edge.x, y: edge.y - (up * ROTATION_HANDLE_DISTANCE) / zoom } }
}
