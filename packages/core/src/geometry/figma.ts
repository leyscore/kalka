import {
  FITTED_CONTAINER_TYPES,
  getAxisAlignedWorldBounds,
  getWorldMatrix,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { radToDeg } from '@kalka/scene-graph/geometry'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import type { Vector } from '@kalka/scene-graph/primitives'

type LayerReader = Pick<SceneGraph, 'getNode'>

/**
 * The angle that Figma gives a transform, in its plugin API and its properties panel: degrees
 * counterclockwise, above -180 and up to 180. Our layers store theirs clockwise.
 */
export function figmaRotation([xx, , , xy]: Mat3): number {
  const degrees = radToDeg(Math.atan2(-xy, xx))
  // A script reads back the angle it set, without what sines and cosines added to it.
  const written = Math.round(degrees * 1e6) / 1e6
  return Math.abs(degrees - written) < 1e-9 ? written + 0 : degrees
}

function parentOf(node: SceneNode, graph: LayerReader): SceneNode | undefined {
  return node.parentId ? graph.getNode(node.parentId) : undefined
}

/** Where the panel counts X and Y from: the container's box, past groups and booleans. */
function panelOrigin(node: SceneNode, graph: LayerReader): Vector {
  let container = parentOf(node, graph)
  while (container && FITTED_CONTAINER_TYPES.has(container.type)) {
    container = parentOf(container, graph)
  }
  return !container || container.type === 'CANVAS'
    ? { x: 0, y: 0 }
    : getAxisAlignedWorldBounds(container, graph)
}

/**
 * X and Y as in Figma's properties panel: from the top left of the container's box on the canvas
 * to that of the layer's, so a turned layer reads where it starts on screen.
 */
export function panelPosition(node: SceneNode, graph: LayerReader): Vector {
  const box = getAxisAlignedWorldBounds(node, graph)
  const origin = panelOrigin(node, graph)
  return { x: box.x - origin.x, y: box.y - origin.y }
}

/** The angle in Figma's properties panel: the layer's on the canvas, half a turn reading 180. */
export function panelRotation(node: SceneNode, graph: LayerReader): number {
  const degrees = figmaRotation(getWorldMatrix(node, graph))
  return degrees === -180 ? 180 : degrees
}

/** The place that a layer takes when `value` is typed for an axis in the panel. */
export function panelPositionChange(
  node: SceneNode,
  graph: LayerReader,
  axis: 'x' | 'y',
  value: number
): Vector {
  const move = { x: 0, y: 0, [axis]: value - panelPosition(node, graph)[axis] }
  const parent = parentOf(node, graph)
  // The move is on the canvas, and the layer's place in its parent's axes, turned and mirrored.
  const [xx, yx, , xy, yy] =
    parent && parent.type !== 'CANVAS' ? getWorldMatrix(parent, graph) : Matrix.identity()
  const toParent = Matrix.invert([xx, yx, 0, xy, yy, 0, 0, 0, 1]) ?? Matrix.identity()
  const { x, y } = Matrix.mapPoint(toParent, move)
  return { x: node.x + x, y: node.y + y }
}

/** The stored angle that a layer takes when `degrees` is typed in the panel. */
export function panelRotationChange(
  node: SceneNode,
  graph: LayerReader,
  degrees: number
): Pick<SceneNode, 'rotation'> {
  const [xx, yx, , xy, yy] = getWorldMatrix(node, graph)
  const isMirrored = xx * yy - yx * xy < 0
  // The short way round, which keeps the stored angle within a turn.
  const past = (degrees - panelRotation(node, graph) + 180) % 360
  const turn = ((past + 360) % 360) - 180
  // The panel counts against the stored angle, and a flip here or around turns that over.
  return { rotation: isMirrored ? node.rotation + turn : node.rotation - turn }
}
