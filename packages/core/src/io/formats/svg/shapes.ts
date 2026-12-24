import type { ArcData, SceneNode, Vector } from '@kalka/scene-graph'
import {
  cornerRadii,
  drawSmoothBox,
  nodeHasRadius,
  nodeHasSmoothCorners,
  polygonVertices
} from '@kalka/scene-graph/geometry'

import { svg, type SVGAttrs, type SVGNode } from './node'
import { round } from './paths'

const at = (x: number, y: number) => `${round(x)} ${round(y)}`

/** A list of points, as `points` takes it. */
export function pointList(points: readonly Vector[]): string {
  return points.map(({ x, y }) => `${round(x)},${round(y)}`).join(' ')
}

/**
 * A box with a radius of its own at each corner, none larger than half a side. Clockwise from the
 * top edge, each corner is a line to where it starts and an arc to where it ends.
 */
function roundedBoxPath(node: SceneNode): string {
  const { width, height } = node
  const fitted = (radius: number) => Math.min(radius, width / 2, height / 2)
  const topLeft = fitted(node.topLeftRadius)
  const topRight = fitted(node.topRightRadius)
  const bottomRight = fitted(node.bottomRightRadius)
  const bottomLeft = fitted(node.bottomLeftRadius)
  const corner = (radius: number, from: string, to: string) =>
    radius > 0 ? `L${from}A${at(radius, radius)} 0 0 1 ${to}` : `L${from}`
  return [
    `M${at(topLeft, 0)}`,
    corner(topRight, at(width - topRight, 0), at(width, topRight)),
    corner(bottomRight, at(width, height - bottomRight), at(width - bottomRight, height)),
    corner(bottomLeft, at(bottomLeft, height), at(0, height - bottomLeft)),
    corner(topLeft, at(0, topLeft), at(topLeft, 0)),
    'Z'
  ].join('')
}

/** A box whose corners are smoothed, as Figma eases them into its edges. */
function smoothBoxPath(node: SceneNode): string {
  const steps: string[] = []
  const box = [0, 0, node.width, node.height]
  drawSmoothBox(
    {
      moveTo: (x, y) => steps.push(`M${at(x, y)}`),
      lineTo: (x, y) => steps.push(`L${at(x, y)}`),
      cubicTo: (x1, y1, x2, y2, x, y) => steps.push(`C${at(x1, y1)} ${at(x2, y2)} ${at(x, y)}`),
      arcTo: (radius, x, y) => steps.push(`A${at(radius, radius)} 0 0 1 ${at(x, y)}`)
    },
    box,
    cornerRadii(node),
    node.cornerSmoothing
  )
  return `${steps.join('')}Z`
}

/**
 * A box layer's edge as one element, which its fills and its clip both follow: a rect, a rect
 * with `rx` and `ry` for one radius, or a path when each corner has its own.
 */
export function boxElement(node: SceneNode, attrs: SVGAttrs): SVGNode {
  const size = { width: round(node.width), height: round(node.height) }
  if (!nodeHasRadius(node)) return svg('rect', { ...size, ...attrs })
  if (nodeHasSmoothCorners(node)) return svg('path', { d: smoothBoxPath(node), ...attrs })
  if (node.independentCorners) return svg('path', { d: roundedBoxPath(node), ...attrs })
  // SVG would clamp each of rx and ry to its own side; the canvas keeps the corner circular.
  const radius = round(Math.min(node.cornerRadius, node.width / 2, node.height / 2))
  return svg('rect', { ...size, rx: radius, ry: radius, ...attrs })
}

/** Angles closer than this to a whole turn draw the whole ellipse. */
const FULL_TURN = 2 * Math.PI - 0.001

/** An ellipse's arc, pie, or ring segment, in the box of `node`. */
function arcPath(node: SceneNode, { startingAngle, endingAngle, innerRadius }: ArcData): string {
  const rx = node.width / 2
  const ry = node.height / 2
  const swept = Math.abs(endingAngle - startingAngle)
  if (innerRadius <= 0 && swept >= FULL_TURN) {
    // An arc cannot end where it starts, so a whole ellipse is two halves.
    const half = `A${at(rx, ry)} 0 1 1`
    return `M${at(0, ry)}${half} ${at(node.width, ry)}${half} ${at(0, ry)}Z`
  }

  /** The point at `angle` on the ellipse `scale` times the size of the outer one. */
  const onEllipse = (angle: number, scale: number) =>
    at(rx + rx * scale * Math.cos(angle), ry + ry * scale * Math.sin(angle))
  const large = swept > Math.PI ? 1 : 0
  const clockwise = endingAngle > startingAngle
  const outer = [
    `M${onEllipse(startingAngle, 1)}`,
    `A${at(rx, ry)} 0 ${large} ${clockwise ? 1 : 0} ${onEllipse(endingAngle, 1)}`
  ].join('')
  if (innerRadius <= 0) return `${outer}L${at(rx, ry)}Z`
  // The ring's inner edge runs back the other way.
  const inner = `A${at(rx * innerRadius, ry * innerRadius)} 0 ${large} ${clockwise ? 0 : 1}`
  return `${outer}L${onEllipse(endingAngle, innerRadius)}${inner} ${onEllipse(startingAngle, innerRadius)}Z`
}

export function ellipseElement(node: SceneNode, attrs: SVGAttrs): SVGNode {
  if (node.arcData) return svg('path', { d: arcPath(node, node.arcData), ...attrs })
  const rx = round(node.width / 2)
  const ry = round(node.height / 2)
  return svg('ellipse', { cx: rx, cy: ry, rx, ry, ...attrs })
}

/** A line from the box's top left corner to its bottom right, which has nothing to fill. */
export function lineElement(node: SceneNode, attrs: SVGAttrs): SVGNode {
  const end = { x2: round(node.width), y2: round(node.height) }
  return svg('line', { x1: 0, y1: 0, ...end, ...attrs, fill: 'none' })
}

/** A star's or polygon's corners, joined. */
export function polygonElement(node: SceneNode, attrs: SVGAttrs): SVGNode {
  return svg('polygon', { points: pointList(polygonVertices(node)), ...attrs })
}
