import type PptxGenJS from 'pptxgenjs'

import type { Effect, SceneNode } from '@kalka/scene-graph'

import type { PlacedLayer } from './placement'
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

/** One of PowerPoint's shapes, as a slide takes it. */
export interface ShapeElement {
  name: PptxGenJS.SHAPE_NAME
  props: PptxGenJS.ShapeProps
}

/** The PowerPoint shape with a layer's outline, over its box. */
function outline(layer: PlacedLayer, type: SceneNode['type']): ShapeElement {
  const box = layer.box()
  const radius = cornerRadius(layer.node)
  if (type === 'ELLIPSE') return { name: 'ellipse', props: box }
  if (radius <= 0) return { name: 'rect', props: box }
  const { x, y } = layer.scale
  const largest = Math.min(box.w, box.h) / 2
  const rectRadius = Math.min(layer.area.inches(radius * Math.min(x, y)), largest)
  return { name: 'roundRect', props: { ...box, rectRadius } }
}

/** A shadow without blur: the layer's shape in the shadow's color, moved and grown. */
function shadowShape(layer: PlacedLayer, opacity: number, shadow: Effect): ShapeElement {
  const { area, node, scale } = layer
  const { x, y, w, h } = layer.box()
  const moved = layer.shift(shadow.offset)
  const growX = area.inches(shadow.spread * scale.x)
  const growY = area.inches(shadow.spread * scale.y)
  // A rounded ellipse is still an ellipse, but its shadow has always been a rounded box.
  const { name, props } = outline(layer, cornerRadius(node) > 0 ? 'RECTANGLE' : node.type)
  return {
    name,
    props: {
      ...props,
      x: x + moved.x - growX,
      y: y + moved.y - growY,
      w: w + growX * 2,
      h: h + growY * 2,
      fill: solid(shadow.color, opacity),
      line: { ...CLEAR, width: 0 }
    }
  }
}

/**
 * The shapes that draw a layer's fill and stroke, back to front; none for a layer without either.
 */
export function shapesOf(layer: PlacedLayer, opacity: number): ShapeElement[] {
  const { area, node } = layer
  const fill = firstVisibleFill(node)
  const stroke = firstVisibleStroke(node)
  const paint = stroke ?? fill
  if (!paint) return []

  const shadow = hardShadow(node)
  const under = shadow ? [shadowShape(layer, opacity, shadow)] : []
  const look: PptxGenJS.ShapeProps = {
    shadow: shadow ? undefined : mapShadow(node, opacity),
    fill: fill?.type === 'SOLID' ? solid(fill.color, opacity * fill.opacity) : { ...CLEAR }
  }
  if (node.type === 'LINE') {
    // A line without a stroke is as thick as its box is tall.
    const width = Math.max(area.points(stroke?.weight ?? node.height), HAIRLINE)
    const line = { ...solid(paint.color, opacity * paint.opacity), width }
    return [...under, { name: 'line', props: { ...layer.box(), ...look, line } }]
  }
  const line: PptxGenJS.ShapeLineProps = stroke
    ? {
        ...solid(stroke.color, opacity * stroke.opacity),
        width: area.points(stroke.weight),
        dashType: stroke.dashPattern?.length ? 'dash' : 'solid'
      }
    : { ...CLEAR, width: 0 }
  const { name, props } = outline(layer, node.type)
  return [...under, { name, props: { ...props, ...look, line } }]
}
