import type { SceneGraph, SceneNode, Vector } from '@kalka/scene-graph'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'

import {
  createSceneGeometry,
  viewportMatrix,
  type RotationPreview,
  type ViewportTransform
} from '#core/geometry'

/**
 * Where a label starts on the page and which way it runs, in degrees. It turns with its layer
 * but never mirrors with it, and keeps its size on screen at any zoom.
 */
interface LabelPlacement extends Vector {
  rotation: number
}

const TOP_LEFT: Vector = { x: 0, y: 0 }
const RADIANS = Math.PI / 180

/** A layer's place on the page with its mirroring undone, and how far that turns it. */
function uprightPlace(graph: SceneGraph, node: SceneNode, preview?: RotationPreview | null) {
  const matrix = createSceneGeometry(graph, preview).unreflectedWorldMatrix(node)
  return { matrix, rotation: (Math.atan2(matrix[3], matrix[0]) * 180) / Math.PI }
}

/** Puts a label at `anchor`, given in the layer's own coordinates. */
export function labelTransform(
  node: SceneNode,
  graph: SceneGraph,
  preview?: RotationPreview | null,
  anchor = TOP_LEFT
): LabelPlacement {
  const { matrix, rotation } = uprightPlace(graph, node, preview)
  return { ...Matrix.mapPoint(matrix, anchor), rotation }
}

/**
 * Puts a frame's name along whichever of its sides reads left to right, so it is never upside
 * down, and gives the frame's size seen from there. `anchor` runs from 0 to 1 over that box.
 */
export function frameLabelPlacement(
  node: SceneNode,
  graph: SceneGraph,
  preview?: RotationPreview | null,
  anchor = TOP_LEFT
) {
  const { matrix, rotation: turned } = uprightPlace(graph, node, preview)
  const quarters = Math.floor((turned + 45) / 90)
  const side = ((quarters % 4) + 4) % 4
  const { width: w, height: h } = node
  // The corner that is at the top left once the frame has turned by so many quarters.
  const corner = [TOP_LEFT, { x: 0, y: h }, { x: w, y: h }, { x: w, y: 0 }][side]
  const [width, height] = side % 2 === 0 ? [w, h] : [h, w]
  const rotation = turned - quarters * 90
  const start = Matrix.mapPoint(matrix, corner)
  const along = Matrix.rotated((rotation * Math.PI) / 180)
  const offset = Matrix.mapPoint(along, { x: anchor.x * width, y: anchor.y * height })
  return { x: start.x + offset.x, y: start.y + offset.y, rotation, width, height }
}

/** From a label's own screen pixels to the page. */
function labelToPage({ x, y, rotation }: LabelPlacement, zoom: number): Mat3 {
  const turned = Matrix.multiply(Matrix.translated(x, y), Matrix.rotated(rotation * RADIANS))
  return Matrix.multiply(turned, Matrix.scaled(1 / zoom, 1 / zoom))
}

/**
 * Where a label draws on screen. An upright label starts on a whole pixel, so its text is crisp
 * and lines up with the field that renames it, which the page also places on whole pixels.
 */
export function labelScreenMatrix(label: LabelPlacement, view: ViewportTransform): Mat3 {
  const matrix = Matrix.multiply(viewportMatrix(view), labelToPage(label, view.zoom))
  const tilted = Math.max(Math.abs(matrix[1]), Math.abs(matrix[3])) >= 1e-9
  return tilted ? matrix : matrix.with(2, Math.round(matrix[2])).with(5, Math.round(matrix[5]))
}

/** A point of the page in a label's own screen pixels, or null when the view has no size. */
export function labelLocalPoint(
  label: LabelPlacement,
  zoom: number,
  point: Vector
): Vector | null {
  const toLabel = Matrix.invert(labelToPage(label, zoom))
  return toLabel && Matrix.mapPoint(toLabel, point)
}
