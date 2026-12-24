import { computeMeasurementSegments, type MeasurementSegment } from '@kalka/core/canvas'
import { viewportMatrix, type ViewportTransform } from '@kalka/core/geometry'
import { drawnLayers, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds, getWorldMatrix } from '@kalka/scene-graph/coordinate'
import { computeBounds } from '@kalka/scene-graph/geometry'
import Matrix from '@kalka/scene-graph/matrix'
import type { Rect } from '@kalka/scene-graph/primitives'

import type { OverlayContext } from '#vue/canvas/svg-overlay/layers/selection'
import { DISTANCE_RED, READOUT } from '#vue/canvas/svg-overlay/look'
import { css, type MeasureText, type OverlayShape, WHITE } from '#vue/canvas/svg-overlay/shapes'

/** The pill of a distance. Its text's baseline is measured from the middle. */
const PILL = { height: 18, radius: 3, padding: 5, baseline: 4 }

const STROKE = css(DISTANCE_RED, 1)

/** The distance label: an orange pill centred on (x, y) holding the rounded value in white. */
function pill(measureText: MeasureText, text: string, x: number, y: number): OverlayShape[] {
  const width = measureText(text, READOUT.fontSize) + PILL.padding * 2
  const left = x - width / 2
  return [
    {
      type: 'rect',
      x: left,
      y: y - PILL.height / 2,
      width,
      height: PILL.height,
      rx: PILL.radius,
      fill: STROKE
    },
    {
      type: 'text',
      x: left + PILL.padding,
      y: y + PILL.baseline,
      text,
      fill: WHITE,
      fontSize: READOUT.fontSize
    }
  ]
}

/**
 * A measured gap in world coordinates: an orange line with its distance in a pill at its middle.
 * Measurement mode and the guide redline both draw it.
 */
export function measurementSegmentShapes(
  view: ViewportTransform,
  measureText: MeasureText,
  segment: MeasurementSegment
): OverlayShape[] {
  const { panX, panY, zoom } = view
  const text = String(Math.round(segment.value))
  if (segment.axis === 'x') {
    const x1 = segment.from * zoom + panX
    const x2 = segment.to * zoom + panX
    const y = segment.cross * zoom + panY
    return [
      { type: 'line', x1, y1: y, x2, y2: y, stroke: STROKE, strokeWidth: 1 },
      ...pill(measureText, text, (x1 + x2) / 2, y)
    ]
  }
  const x = segment.cross * zoom + panX
  const y1 = segment.from * zoom + panY
  const y2 = segment.to * zoom + panY
  return [
    { type: 'line', x1: x, y1, x2: x, y2, stroke: STROKE, strokeWidth: 1 },
    ...pill(measureText, text, x, (y1 + y2) / 2)
  ]
}

function selectedBounds(graph: SceneGraph, selectedIds: ReadonlySet<string>): Rect | null {
  const boxes = [...selectedIds].flatMap((id) => {
    const node = graph.getNode(id)
    return node ? [getAxisAlignedWorldBounds(node, drawnLayers(graph))] : []
  })
  return boxes.length > 0 ? computeBounds(boxes) : null
}

/** The hovered layer's outline, as a quad on screen. */
function targetOutline(context: OverlayContext, target: SceneNode): OverlayShape {
  const matrix = Matrix.multiply(
    viewportMatrix(context.view),
    getWorldMatrix(target, drawnLayers(context.graph))
  )
  const { width: w, height: h } = target
  return {
    type: 'polygon',
    points: Matrix.mapPoints(matrix, [0, 0, w, 0, w, h, 0, h]),
    stroke: STROKE,
    strokeWidth: 1
  }
}

/**
 * Measurement mode (Alt held): the distances from the selection to the hovered layer, with the
 * hovered layer outlined. Draw it only while measuring, as the Skia pass does; the hovered id is
 * the raw `overlays.hoveredNodeId`, which measuring hides from the hover layer.
 */
export function measurementsLayer(context: OverlayContext): OverlayShape[] {
  const { graph, selectedIds } = context
  const targetId = context.overlays.hoveredNodeId
  if (!targetId || selectedIds.size === 0 || selectedIds.has(targetId)) return []
  const target = graph.getNode(targetId)
  const from = selectedBounds(graph, selectedIds)
  if (!target || !from) return []
  const segments = computeMeasurementSegments(
    from,
    getAxisAlignedWorldBounds(target, drawnLayers(graph))
  )
  return [
    targetOutline(context, target),
    ...segments.flatMap((segment) =>
      measurementSegmentShapes(context.view, context.measureText, segment)
    )
  ]
}
