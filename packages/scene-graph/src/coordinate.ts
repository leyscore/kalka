import { degToRad, Extent, radToDeg, turningPoint } from './geometry'
import type { SceneGraph, SceneNode } from './index'
import Matrix, { type Mat3 } from './matrix'
import { FITTED_CONTAINER_TYPES } from './node-defaults'
import type { Rect, Size, Vector } from './primitives'

export interface LayerReader extends Pick<SceneGraph, 'getNode'> {
  /** How far from its place the canvas draws a layer, for a reader that counts it in. */
  shiftOf?: (id: string) => Vector | undefined
}

const ORIGIN: Vector = { x: 0, y: 0 }

function parentOf(node: SceneNode, graph: LayerReader): SceneNode | undefined {
  return node.parentId ? graph.getNode(node.parentId) : undefined
}

/** What {@link getNodeLocalMatrix} reads of a layer. */
type PlacedNode = Pick<
  SceneNode,
  'type' | 'x' | 'y' | 'width' | 'height' | 'rotation' | 'flipX' | 'flipY'
>

/**
 * Maps a layer's own axes into its parent's: turned about its origin, mirrored within its box, then
 * moved to `position`. A renderer that places the layer itself passes a zero position.
 */
export function getNodeLocalMatrix(node: PlacedNode, position: Vector = node): Mat3 {
  const { width, height, rotation, flipX, flipY } = node
  const mirrorX = flipX ? -1 : 1
  const mirrorY = flipY ? -1 : 1
  // Mirrored within its box, a layer starts from the box's far side.
  const x = flipX ? position.x + width : position.x
  const y = flipY ? position.y + height : position.y
  if (!rotation) return [mirrorX, 0, x, 0, mirrorY, y, 0, 0, 1]

  const pivot = turningPoint(node)
  const [xx, yx, dx, xy, yy, dy] = Matrix.rotated(degToRad(rotation), pivot.x, pivot.y)
  return [
    mirrorX * xx,
    mirrorX * yx,
    mirrorX * dx + x,
    mirrorY * xy,
    mirrorY * yy,
    mirrorY * dy + y,
    0,
    0,
    1
  ]
}

/** Maps a layer's own axes onto the canvas, through every layer it sits in. */
export function getWorldMatrix(node: SceneNode, graph: LayerReader): Mat3 {
  const parent = parentOf(node, graph)
  const outer = parent ? getWorldMatrix(parent, graph) : Matrix.identity()
  const shift = graph.shiftOf?.(node.id)
  const position = shift && { x: node.x + shift.x, y: node.y + shift.y }
  return Matrix.multiply(outer, getNodeLocalMatrix(node, position))
}

/** Where a parent sits on the page; at the origin when there is none or it is the document. */
export function getParentWorldMatrix(
  parent: SceneNode | undefined,
  graph: LayerReader & Pick<SceneGraph, 'rootId'>
): Mat3 {
  const atRoot = !parent || parent.id === graph.rootId
  return atRoot ? Matrix.identity() : getWorldMatrix(parent, graph)
}

/**
 * From the coordinates of a layer's parent to those of the closest frame around it. Groups and
 * booleans in between do not count for Figma's plugin API: there, `x` and `y` are always relative
 * to the frame.
 */
export function getParentToContainerMatrix(node: SceneNode, graph: LayerReader): Mat3 {
  let toContainer = Matrix.identity()
  let parent = parentOf(node, graph)
  while (parent && FITTED_CONTAINER_TYPES.has(parent.type)) {
    toContainer = Matrix.multiply(getNodeLocalMatrix(parent), toContainer)
    parent = parentOf(parent, graph)
  }
  return toContainer
}

export function isTranslationOnly([xx, yx, , xy, yy]: Mat3): boolean {
  return xx === 1 && yy === 1 && yx === 0 && xy === 0
}

function addCorners(extent: Extent, matrix: Mat3, { width, height }: Size): void {
  for (const corner of [ORIGIN, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }]) {
    const { x, y } = Matrix.mapPoint(matrix, corner)
    extent.addPoint(x, y)
  }
}

/** The upright box around a layer's own box, once mapped through `matrix`. */
export function getAxisAlignedBoundsThrough(matrix: Mat3, size: Size): Rect {
  const extent = new Extent()
  addCorners(extent, matrix, size)
  return extent.toRect()
}

export function getAxisAlignedWorldBounds(node: SceneNode, graph: LayerReader): Rect {
  return getAxisAlignedBoundsThrough(getWorldMatrix(node, graph), node)
}

/** The upright box around a layer, in its parent's axes. */
export function getNodeWorldBounds(node: SceneNode): Rect {
  return getAxisAlignedBoundsThrough(getNodeLocalMatrix(node), node)
}

/**
 * The box around the layers in the axes of `parentId`, where a group, frame or boolean made from
 * them goes. In a turned or mirrored parent the box follows the parent, so the layers stay where
 * they are drawn once inside it.
 */
export function getAxisAlignedBoundsInParent(
  nodes: readonly SceneNode[],
  parentId: string,
  graph: Pick<SceneGraph, 'getNode' | 'rootId'>
): Rect {
  const parentWorld = getParentWorldMatrix(graph.getNode(parentId), graph)
  const toParent = Matrix.invert(parentWorld) ?? Matrix.identity()
  const extent = new Extent()
  for (const node of nodes) {
    addCorners(extent, Matrix.multiply(toParent, getWorldMatrix(node, graph)), node)
  }
  return extent.toRect()
}

/** Where a layer's own top left corner lands on the canvas. */
export function getAbsolutePosition(node: SceneNode, graph: LayerReader): Vector {
  return Matrix.mapPoint(getWorldMatrix(node, graph), ORIGIN)
}

/** A layer on the canvas: its corner, its center, its turn and the upright box around it. */
export function getAbsolutePositionFull(node: SceneNode, graph: LayerReader) {
  const world = getWorldMatrix(node, graph)
  const box = getAxisAlignedBoundsThrough(world, node)
  const center = Matrix.mapPoint(world, { x: node.width / 2, y: node.height / 2 })
  const [xx, yx, , xy, yy] = world
  const isMirrored = xx * yy - yx * xy < 0
  const turn = Math.atan2(xy, xx)
  return {
    ...Matrix.mapPoint(world, ORIGIN),
    boundX: box.x,
    boundY: box.y,
    width: box.width,
    height: box.height,
    rotation: (isMirrored ? -turn : turn) * radToDeg(1),
    centerX: center.x,
    centerY: center.y
  }
}

/**
 * Where a layer's eight resize handles are on the canvas. They sit on the layer's box, or on
 * `box` in its own axes: text on a path is drawn with handles around its letters.
 */
export function getWorldHandles(
  node: SceneNode,
  graph: LayerReader,
  { x: left, y: top, width, height }: Rect = { ...ORIGIN, width: node.width, height: node.height }
) {
  const world = getWorldMatrix(node, graph)
  const at = (x: number, y: number) => Matrix.mapPoint(world, { x, y })
  const middle = left + width / 2
  const center = top + height / 2
  const right = left + width
  const bottom = top + height
  return {
    nw: at(left, top),
    n: at(middle, top),
    ne: at(right, top),
    e: at(right, center),
    se: at(right, bottom),
    s: at(middle, bottom),
    sw: at(left, bottom),
    w: at(left, center)
  }
}

/**
 * The place, turn and flips that draw a layer with the given world matrix under a parent whose own
 * is `parentWorld`, or null when that parent has no inverse. The layer keeps its horizontal flip:
 * a mirrored result is told by the vertical one.
 */
export function localTransformFromWorld(
  node: SceneNode,
  world: Mat3,
  parentWorld: Mat3
): Pick<SceneNode, 'x' | 'y' | 'rotation' | 'flipX' | 'flipY'> | null {
  const toParent = Matrix.invert(parentWorld)
  if (!toParent) return null
  const [xx, yx, x, xy, yy, y] = Matrix.multiply(toParent, world)
  const mirrorX = node.flipX ? -1 : 1
  const mirrorY = xx * yy - yx * xy < 0 ? -mirrorX : mirrorX
  const degrees = radToDeg(Math.atan2(mirrorY * xy, mirrorX * xx))
  const turned = {
    // What is left of an upright layer after two matrix products.
    rotation: Math.abs(degrees) < 1e-9 ? 0 : degrees,
    flipX: mirrorX < 0,
    flipY: mirrorY < 0
  }
  const [, , startX, , , startY] = getNodeLocalMatrix({ ...node, ...turned }, ORIGIN)
  return { ...turned, x: x - startX, y: y - startY }
}
