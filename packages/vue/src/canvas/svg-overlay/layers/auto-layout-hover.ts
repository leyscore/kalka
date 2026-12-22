import type { RenderOverlays } from '@kalka/core/canvas'
import {
  AUTO_LAYOUT_HOVER_BLUE,
  AUTO_LAYOUT_HOVER_BLUE_FILL,
  AUTO_LAYOUT_HOVER_GAP_PILL,
  AUTO_LAYOUT_HOVER_MAGENTA,
  AUTO_LAYOUT_HOVER_MAGENTA_FILL,
  AUTO_LAYOUT_HOVER_PADDING_PILL,
  AUTO_LAYOUT_HOVER_STRIPE_GAP,
  AUTO_LAYOUT_HOVER_STRIPE_WIDTH,
  AUTO_LAYOUT_HOVER_STROKE_WIDTH,
  AUTO_LAYOUT_HOVER_TICK_LENGTH,
  AUTO_LAYOUT_HOVER_VALUE_OFFSET,
  AUTO_LAYOUT_HOVER_VALUE_PILL_HEIGHT,
  AUTO_LAYOUT_HOVER_VALUE_PILL_PADDING_X,
  AUTO_LAYOUT_HOVER_VALUE_PILL_RADIUS,
  VALUE_FONT_SIZE
} from '@kalka/core/constants'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Color, Vector } from '@kalka/scene-graph/primitives'

import {
  box,
  line,
  lineAt,
  nodesOf,
  pointIn,
  screenPoint,
  screenRect,
  type Axis
} from '#vue/canvas/svg-overlay/draw'
import { childOutlines, isFlow } from '#vue/canvas/svg-overlay/layers/outlines'
import type { OverlayContext } from '#vue/canvas/svg-overlay/layers/selection'
import { css, WHITE, type OverlayShape } from '#vue/canvas/svg-overlay/shapes'

type Hover = NonNullable<RenderOverlays['autoLayoutHover']>
type Side = NonNullable<Hover['side']>
/** A region in canvas coordinates. */
type Region = [x: number, y: number, width: number, height: number]

const SIDES: readonly Side[] = ['top', 'bottom', 'left', 'right']
/** Baseline of the pill's digits below the pill's center, which centres their ink in it. */
const PILL_TEXT_OFFSET_Y = 4
/** Figma's padding and gap values are Inter SemiBold. */
const PILL_FONT_WEIGHT = 600

function rectOf([x, y, width, height]: Region) {
  return { x, y, width, height }
}

/**
 * The gaps between consecutive flow children, across the content box: the regions that hovering
 * reads the spacing from.
 */
export function autoLayoutGapRects(node: SceneNode, graph: SceneGraph): Region[] {
  if (node.itemSpacing <= 0) return []
  const { x, y } = graph.getAbsolutePosition(node.id)
  const isRow = node.layoutMode === 'HORIZONTAL'
  const inner = isRow
    ? node.height - node.paddingTop - node.paddingBottom
    : node.width - node.paddingLeft - node.paddingRight
  const flow = nodesOf(graph, node.childIds).filter(
    (child) => child.visible && child.layoutPositioning !== 'ABSOLUTE'
  )
  return flow.slice(1).flatMap((next, index): Region[] => {
    const before = flow[index]
    const start = isRow ? before.x + before.width : before.y + before.height
    const size = (isRow ? next.x : next.y) - start
    if (size <= 0) return []
    return isRow
      ? [[x + start, y + node.paddingTop, size, inner]]
      : [[x + node.paddingLeft, y + start, inner, size]]
  })
}

/** The full-bleed band of one padding side, in canvas coordinates. */
export function autoLayoutPaddingRect(
  node: SceneNode,
  graph: SceneGraph,
  side: Hover['side']
): Region | null {
  const { x, y } = graph.getAbsolutePosition(node.id)
  const { width, height, paddingTop, paddingRight, paddingBottom, paddingLeft } = node
  switch (side) {
    case 'top':
      return [x, y, width, paddingTop]
    case 'bottom':
      return [x, y + height - paddingBottom, width, paddingBottom]
    case 'left':
      return [x, y, paddingLeft, height]
    case 'right':
      return [x + width - paddingRight, y, paddingRight, height]
    default:
      return null
  }
}

/**
 * Hatching across a screen rectangle: stripes at 45°, up and to the right, that cross its bottom
 * edge's line every `gap` pixels, each cut where it leaves the rectangle.
 */
export function stripeSegments(
  left: number,
  top: number,
  right: number,
  bottom: number,
  gap = AUTO_LAYOUT_HOVER_STRIPE_GAP
): [x1: number, y1: number, x2: number, y2: number][] {
  const height = bottom - top
  if (height <= 0 || right <= left || gap <= 0) return []
  const stripes: ReturnType<typeof stripeSegments> = []
  // A stripe climbs as far as it moves right, so where it is cut on one axis gives the other.
  for (let foot = left - height; foot < right; foot += gap) {
    const from = Math.max(left, foot)
    const to = Math.min(right, foot + height)
    if (to > from) stripes.push([from, bottom - (from - foot), to, bottom - (to - foot)])
  }
  return stripes
}

export function stripedRect(
  { view }: OverlayContext,
  region: Region,
  color: Color,
  fill: Color
): OverlayShape[] {
  const area = screenRect(view, rectOf(region))
  if (area.width <= 0 || area.height <= 0) return []
  const paint = { stroke: css(color), strokeWidth: AUTO_LAYOUT_HOVER_STRIPE_WIDTH }
  const { x, y, width, height } = area
  return [
    box(area, { fill: css(fill) }),
    ...stripeSegments(x, y, x + width, y + height).map(([x1, y1, x2, y2]) =>
      line({ x: x1, y: y1 }, { x: x2, y: y2 }, paint)
    )
  ]
}

/** A value in a pill as wide as its text, its digits centred, as Figma draws padding and gaps. */
export function valuePill(
  { measureText }: OverlayContext,
  text: string,
  x: number,
  y: number,
  color: Color
): OverlayShape[] {
  const width = measureText(text, VALUE_FONT_SIZE) + AUTO_LAYOUT_HOVER_VALUE_PILL_PADDING_X * 2
  const height = AUTO_LAYOUT_HOVER_VALUE_PILL_HEIGHT
  return [
    box(
      { x: x - width / 2, y: y - height / 2, width, height },
      { rx: AUTO_LAYOUT_HOVER_VALUE_PILL_RADIUS, fill: css(color) }
    ),
    {
      type: 'text',
      x,
      y: y + PILL_TEXT_OFFSET_Y,
      text,
      fill: WHITE,
      fontSize: VALUE_FONT_SIZE,
      fontWeight: PILL_FONT_WEIGHT,
      anchor: 'middle'
    }
  ]
}

/** What the pointer is over: the regions to hatch, their colors, and the value they show. */
function hoveredSpace(node: SceneNode, graph: SceneGraph, { kind, side }: Hover) {
  if (kind === 'spacing' || kind === 'spacing-value')
    return {
      regions: autoLayoutGapRects(node, graph),
      color: AUTO_LAYOUT_HOVER_MAGENTA,
      fill: AUTO_LAYOUT_HOVER_MAGENTA_FILL,
      pill: AUTO_LAYOUT_HOVER_GAP_PILL,
      value: kind === 'spacing-value' ? node.itemSpacing : null
    }
  const band = autoLayoutPaddingRect(node, graph, side)
  if (!band || (kind !== 'padding' && kind !== 'padding-value')) return null
  const [, , width, height] = band
  const padding = side === 'left' || side === 'right' ? width : height
  return {
    regions: [band],
    color: AUTO_LAYOUT_HOVER_BLUE,
    fill: AUTO_LAYOUT_HOVER_BLUE_FILL,
    pill: AUTO_LAYOUT_HOVER_PADDING_PILL,
    value: kind === 'padding-value' ? padding : null
  }
}

function hoveredSpaceShapes(context: OverlayContext, node: SceneNode, hover: Hover) {
  const space = hoveredSpace(node, context.graph, hover)
  if (!space) return []
  const { regions, color, fill, pill, value } = space
  const shapes = regions.flatMap((region) => stripedRect(context, region, color, fill))
  const first = regions.at(0)
  if (value === null || !first) return shapes
  // The pill sits up and right of the region's center, so it clears the tick there.
  const center = screenPoint(context.view, pointIn(rectOf(first)))
  const x = center.x + AUTO_LAYOUT_HOVER_VALUE_OFFSET
  const y = center.y - AUTO_LAYOUT_HOVER_VALUE_OFFSET
  return [...shapes, ...valuePill(context, String(Math.round(value)), x, y, pill)]
}

/** A short line in the middle of each padded side, in blue, and of each gap, in magenta. */
function ticks({ graph, view }: OverlayContext, node: SceneNode): OverlayShape[] {
  const tick = (at: Vector, axis: Axis, color: Color) => {
    const center = screenPoint(view, at)
    const along = axis === 'x' ? center.y : center.x
    const reach = AUTO_LAYOUT_HOVER_TICK_LENGTH
    return lineAt(axis, center[axis], [along - reach, along + reach], {
      stroke: css(color),
      strokeWidth: AUTO_LAYOUT_HOVER_STROKE_WIDTH
    })
  }
  const paddings = SIDES.flatMap((side) => {
    const band = autoLayoutPaddingRect(node, graph, side)
    const axis = side === 'left' || side === 'right' ? 'x' : 'y'
    if (!band || band[axis === 'x' ? 2 : 3] <= 0) return []
    return [tick(pointIn(rectOf(band)), axis, AUTO_LAYOUT_HOVER_BLUE)]
  })
  // Gaps are marked in line with the frame's own middle, whatever its paddings.
  const { x, y } = graph.getAbsolutePosition(node.id)
  const middle = pointIn({ x, y, width: node.width, height: node.height })
  const axis = node.layoutMode === 'HORIZONTAL' ? 'x' : 'y'
  const gaps = autoLayoutGapRects(node, graph).map((gap) =>
    tick({ ...middle, [axis]: pointIn(rectOf(gap))[axis] }, axis, AUTO_LAYOUT_HOVER_MAGENTA)
  )
  return [...paddings, ...gaps]
}

/**
 * Auto layout spacing and padding feedback for the hovered part of a selected flow frame:
 * hatched gaps or padding band, the value pill when the tick is hovered, and the ticks. Hidden
 * while layers transform; the caller also leaves it out while measuring.
 */
export function autoLayoutHoverLayer(context: OverlayContext): OverlayShape[] {
  const { autoLayoutHover: hover, transforming } = context.overlays
  if (!hover || transforming) return []
  const node = context.graph.getNode(hover.nodeId)
  if (!node || !isFlow(node)) return []
  return [
    ...(hover.kind === 'children' ? childOutlines(context, node) : []),
    ...hoveredSpaceShapes(context, node, hover),
    ...ticks(context, node)
  ]
}
