import {
  getWorldMatrix,
  TransformMatrix,
  type Mat3,
  type SceneGraph,
  type SceneNode,
  type Vector
} from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import { round2 } from './style'

/** PowerPoint drops an element without a size. */
const SMALLEST_SIDE = 0.01
const EPSILON = 1e-6
const POINTS_PER_INCH = 72

/** A layer's size, at least a pixel, since a slide is measured by it. */
export function sizeOf({ width, height }: SceneNode): Size {
  return { width: Math.max(width, 1), height: Math.max(height, 1) }
}

/** The part of a slide that shows its frame: as large as fits, in the middle, in inches. */
export class SlideArea {
  readonly left: number
  readonly top: number
  readonly #pxPerInch: number

  constructor(frame: Size, slide: Size) {
    const inchesPerPx = Math.min(slide.width / frame.width, slide.height / frame.height)
    this.left = (slide.width - frame.width * inchesPerPx) / 2
    this.top = (slide.height - frame.height * inchesPerPx) / 2
    this.#pxPerInch = 1 / inchesPerPx
  }

  /** Whether the frame reaches the slide's edges, so the slide's background can stand for it. */
  get isWholeSlide(): boolean {
    return Math.abs(this.left) < EPSILON && Math.abs(this.top) < EPSILON
  }

  inches(px: number): number {
    return px / this.#pxPerInch
  }

  /** Pixels in points, which PowerPoint measures type and strokes by. */
  points(px: number): number {
    return (px * POINTS_PER_INCH) / this.#pxPerInch
  }
}

/** A layer where a slide shows it. `matrix` goes from the layer to the slide's frame. */
export class PlacedLayer {
  constructor(
    readonly node: SceneNode,
    readonly area: SlideArea,
    readonly matrix: Mat3
  ) {}

  /** How much larger the layer is drawn along its width and height. */
  get scale(): Vector {
    const [a, b, , c, d] = this.matrix
    return { x: Math.hypot(a, c), y: Math.hypot(b, d) }
  }

  /** An offset along the layer's axes, such as its shadow's, in inches along the slide's. */
  shift({ x, y }: Vector): Vector {
    const [a, b, , c, d] = this.matrix
    return { x: this.area.inches(a * x + b * y), y: this.area.inches(c * x + d * y) }
  }

  /**
   * An element's box over the layer, in inches: PowerPoint turns it about its centre by `rotate`
   * degrees, then mirrors it.
   */
  box() {
    const { area, matrix, node, scale } = this
    const [a, b, , c, d] = matrix
    const [middleX, middleY] = TransformMatrix.mapPoints(matrix, [node.width / 2, node.height / 2])
    const flipH = a * d - b * c < 0
    const turn = flipH ? Math.atan2(-c, d) : Math.atan2(c, a)
    const w = Math.max(area.inches(node.width * scale.x), SMALLEST_SIDE)
    const h = Math.max(area.inches(node.height * scale.y), SMALLEST_SIDE)
    return {
      x: area.left + area.inches(middleX) - w / 2,
      y: area.top + area.inches(middleY) - h / 2,
      w,
      h,
      rotate: round2((turn * 180) / Math.PI),
      flipH
    }
  }

  /** Whether the layer is flattened, skewed, or in perspective, which no PowerPoint box can be. */
  get isDistorted(): boolean {
    const [a, b, , c, d, , px, py, pw] = this.matrix
    const { x, y } = this.scale
    const isFlat = x <= EPSILON || y <= EPSILON
    const isFlatOn = [px, py, pw - 1].every((term) => Math.abs(term) <= EPSILON)
    // Its sides stay square to each other unless it is skewed.
    const isSkewed = Math.abs(a * b + c * d) > EPSILON * x * y
    return isFlat || !isFlatOn || isSkewed
  }
}

/** Places layers on the slide of `frame`, which stays upright there even when it is rotated. */
export function placerFor(graph: SceneGraph, frame: SceneNode, slide: Size) {
  const area = new SlideArea(sizeOf(frame), slide)
  const toFrame = TransformMatrix.invert(getWorldMatrix(frame, graph)) ?? TransformMatrix.identity()
  return (node: SceneNode) =>
    new PlacedLayer(node, area, TransformMatrix.multiply(toFrame, getWorldMatrix(node, graph)))
}
