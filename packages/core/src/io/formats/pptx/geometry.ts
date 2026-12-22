import {
  getWorldMatrix,
  TransformMatrix,
  type Mat3,
  type SceneGraph,
  type SceneNode,
  type Vector
} from '@kalka/scene-graph'

import { round2 } from './style'

/** PowerPoint drops an element without a size. */
const SMALLEST_SIDE = 0.01
const EPSILON = 1e-6
const POINTS_PER_INCH = 72

/** Where a slide shows the scene: its frame, scaled to fit and centred. Offsets are in inches. */
export interface PPTXGeometryContext {
  graph: SceneGraph
  pxPerInch: number
  /** From the page to the slide's own frame, so a rotated frame stays upright on its slide. */
  toSlideSpace: Mat3
  offsetX: number
  offsetY: number
}

/** An element's box in inches, before it turns about its centre by `rotate` degrees. */
export interface SlideBox {
  x: number
  y: number
  w: number
  h: number
  rotate: number
  flipH: boolean
}

export function inch(ctx: PPTXGeometryContext, px: number): number {
  return px / ctx.pxPerInch
}

/** Pixels in points, which PowerPoint measures type and strokes by. */
export function pt(ctx: PPTXGeometryContext, px: number): number {
  return (px * POINTS_PER_INCH) / ctx.pxPerInch
}

function matrixOf(ctx: PPTXGeometryContext, node: SceneNode): Mat3 {
  return TransformMatrix.multiply(ctx.toSlideSpace, getWorldMatrix(node, ctx.graph))
}

/** How much larger a matrix draws along a layer's width and height. */
function scaleOf([a, b, , c, d]: Mat3): Vector {
  return { x: Math.hypot(a, c), y: Math.hypot(b, d) }
}

export function nodeScale(ctx: PPTXGeometryContext, node: SceneNode): Vector {
  return scaleOf(matrixOf(ctx, node))
}

/** An offset along a layer's axes, such as its shadow's, in inches along the slide's. */
export function transformNodeVector(
  ctx: PPTXGeometryContext,
  node: SceneNode,
  { x, y }: Vector
): Vector {
  const [a, b, , c, d] = matrixOf(ctx, node)
  return { x: inch(ctx, a * x + b * y), y: inch(ctx, c * x + d * y) }
}

/** The box that shows a layer where the slide's frame does: PowerPoint turns it, then mirrors. */
export function nodeBox(ctx: PPTXGeometryContext, node: SceneNode): SlideBox {
  const matrix = matrixOf(ctx, node)
  const [a, b, , c, d] = matrix
  const scale = scaleOf(matrix)
  const middle = [node.width / 2, node.height / 2]
  const [centreX, centreY] = TransformMatrix.mapPoints(matrix, middle)
  const flipH = a * d - b * c < 0
  const turn = flipH ? Math.atan2(-c, d) : Math.atan2(c, a)
  const w = Math.max(inch(ctx, node.width * scale.x), SMALLEST_SIDE)
  const h = Math.max(inch(ctx, node.height * scale.y), SMALLEST_SIDE)
  return {
    x: ctx.offsetX + inch(ctx, centreX) - w / 2,
    y: ctx.offsetY + inch(ctx, centreY) - h / 2,
    w,
    h,
    rotate: round2((turn * 180) / Math.PI),
    flipH
  }
}

/** Whether a layer is flattened, skewed, or in perspective, which no PowerPoint box can be. */
export function hasUnsupportedTransform(ctx: PPTXGeometryContext, node: SceneNode): boolean {
  const matrix = matrixOf(ctx, node)
  const [a, b, , c, d, , px, py, pw] = matrix
  const scale = scaleOf(matrix)
  const isFlat = scale.x <= EPSILON || scale.y <= EPSILON
  const isFlatOn = [px, py, pw - 1].every((term) => Math.abs(term) <= EPSILON)
  // Its sides stay square to each other unless it is skewed.
  const isSkewed = Math.abs(a * b + c * d) > EPSILON * scale.x * scale.y
  return isFlat || !isFlatOn || isSkewed
}
