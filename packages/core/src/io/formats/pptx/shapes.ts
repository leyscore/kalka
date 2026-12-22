import type { Effect, SceneNode } from '@kalka/scene-graph'

import { inch, nodeBox, nodeScale, pt, transformNodeVector, type SlideBox } from './geometry'
import type { SlideContext } from './slide'
import {
  CLEAR,
  cornerRadius,
  firstVisibleFill,
  firstVisibleStroke,
  hardShadow,
  mapShadow,
  solid
} from './style'

/** The thinnest line PowerPoint shows, in points. */
const HAIRLINE = 0.25

/** The PowerPoint shape that draws a layer, with what only that shape takes. */
function outline(ctx: SlideContext, node: SceneNode, box: SlideBox) {
  const radius = cornerRadius(node)
  if (node.type === 'ELLIPSE') return { name: 'ellipse', props: {} } as const
  if (radius <= 0) return { name: 'rect', props: {} } as const
  const scale = nodeScale(ctx, node)
  const largest = Math.min(box.w, box.h) / 2
  const rectRadius = Math.min(inch(ctx, radius * Math.min(scale.x, scale.y)), largest)
  return { name: 'roundRect', props: { rectRadius } } as const
}

/** Draws a shadow without blur as the layer's shape in the shadow's color, moved and grown. */
function addHardShadow(
  ctx: SlideContext,
  node: SceneNode,
  opacity: number,
  { offset, spread, color }: Effect
): void {
  const box = nodeBox(ctx, node)
  const moved = transformNodeVector(ctx, node, offset)
  const scale = nodeScale(ctx, node)
  const growX = inch(ctx, spread * scale.x)
  const growY = inch(ctx, spread * scale.y)
  // A rounded ellipse is still an ellipse, but its shadow has always been a rounded box.
  const rounded = cornerRadius(node) > 0 ? { ...node, type: 'RECTANGLE' as const } : node
  const { name, props } = outline(ctx, rounded, box)
  ctx.slide.addShape(name, {
    ...box,
    x: box.x + moved.x - growX,
    y: box.y + moved.y - growY,
    w: box.w + growX * 2,
    h: box.h + growY * 2,
    fill: solid(color, opacity),
    line: { ...CLEAR, width: 0 },
    ...props
  })
}

/** Draws a layer's fill and stroke as a PowerPoint shape; nothing for a layer without either. */
export function addShape(ctx: SlideContext, node: SceneNode, opacity: number): void {
  const fill = firstVisibleFill(node)
  const stroke = firstVisibleStroke(node)
  const paint = stroke ?? fill
  if (!paint) return

  const shadow = hardShadow(node)
  if (shadow) addHardShadow(ctx, node, opacity, shadow)
  const box = nodeBox(ctx, node)
  const common = {
    ...box,
    shadow: shadow ? undefined : mapShadow(node, opacity),
    fill: fill?.type === 'SOLID' ? solid(fill.color, opacity * fill.opacity) : { ...CLEAR }
  }
  ctx.stats.editable += 1

  if (node.type === 'LINE') {
    // A line without a stroke is as thick as its box is tall.
    const width = Math.max(pt(ctx, stroke?.weight ?? node.height), HAIRLINE)
    const line = { ...solid(paint.color, opacity * paint.opacity), width }
    ctx.slide.addShape('line', { ...common, line })
    return
  }
  const line = stroke
    ? {
        ...solid(stroke.color, opacity * stroke.opacity),
        width: pt(ctx, stroke.weight),
        dashType: stroke.dashPattern?.length ? ('dash' as const) : ('solid' as const)
      }
    : { ...CLEAR, width: 0 }
  const { name, props } = outline(ctx, node, box)
  ctx.slide.addShape(name, { ...common, line, ...props })
}
