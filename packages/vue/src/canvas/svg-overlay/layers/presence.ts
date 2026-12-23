import type { PresenceCursor } from '@kalka/core/canvas'
import { drawnLayers } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'

import type { OverlayContext } from '#vue/canvas/svg-overlay/layers/selection'
import { css, type MeasureText, type OverlayShape, WHITE } from '#vue/canvas/svg-overlay/shapes'

/** The pointer of kalka.design's hero: a plain arrow, its tip on the point it shows. */
const ARROW = [0, 0, 15, 7.5, 8.4, 9.2, 5.3, 15.5]
const ARROW_SCALE = 0.95
/**
 * The name tag: its pill from the pointer's tip, and the text in it. `drop` puts
 * the baseline of 11px Inter below the pill's middle; a name past `maxText` is cut.
 */
const TAG = {
  left: 10,
  top: 13,
  height: 19,
  padding: 7,
  radius: 7,
  fontSize: 11,
  drop: 4,
  maxText: 160
}
/** The sparkle that marks an agent's name, and the room after it. */
const SPARKLE = { radius: 4, gap: 4 }
const ELLIPSIS = '…'
const SELECTION_ALPHA = 0.6
const SELECTION_STROKE_WIDTH = 1.5

function selectionOutlines(context: OverlayContext, cursor: PresenceCursor): OverlayShape[] {
  const { graph, view } = context
  const { panX, panY, zoom } = view
  const paint = {
    stroke: css(cursor.color, SELECTION_ALPHA),
    strokeWidth: SELECTION_STROKE_WIDTH
  }
  const shapes: OverlayShape[] = []
  // An agent's JSX is outlined as it streams in, before its layers exist.
  for (const rect of cursor.outline ?? []) {
    shapes.push({
      type: 'rect',
      x: rect.x * zoom + panX,
      y: rect.y * zoom + panY,
      width: rect.width * zoom,
      height: rect.height * zoom,
      ...paint
    })
  }
  for (const nodeId of cursor.selection ?? []) {
    const node = graph.getNode(nodeId)
    if (!node) continue
    // A box from x, y, width and height would miss the rotation and flips of the layer and its
    // parents.
    const corners = Matrix.mapPoints(getWorldMatrix(node, drawnLayers(graph)), [
      0,
      0,
      node.width,
      0,
      node.width,
      node.height,
      0,
      node.height
    ])
    shapes.push({
      type: 'polygon',
      points: Array.from(corners, (value, index) =>
        index % 2 === 0 ? value * zoom + panX : value * zoom + panY
      ),
      ...paint
    })
  }
  return shapes
}

function arrowPoints(x: number, y: number): number[] {
  return ARROW.map((value, index) => (index % 2 === 0 ? x : y) + value * ARROW_SCALE)
}

/** Eight points of a star, alternating between `R` and a third of it, as flat x, y pairs. */
function sparklePoints(cx: number, cy: number, R: number): number[] {
  const inner = R * 0.32
  return [
    cx,
    cy - R,
    cx + inner,
    cy - inner,
    cx + R,
    cy,
    cx + inner,
    cy + inner,
    cx,
    cy + R,
    cx - inner,
    cy + inner,
    cx - R,
    cy,
    cx - inner,
    cy - inner
  ]
}

/** `text` cut to fit `maxWidth`, ending with an ellipsis when it was cut, and its width. */
export function fitLabel(
  measureText: MeasureText,
  text: string,
  fontSize: number,
  maxWidth: number
): { text: string; width: number } {
  const full = measureText(text, fontSize)
  if (full <= maxWidth) return { text, width: full }
  const chars = Array.from(text)
  let low = 0
  let high = chars.length
  // The longest prefix that still fits with the ellipsis.
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (measureText(chars.slice(0, mid).join('') + ELLIPSIS, fontSize) <= maxWidth) low = mid
    else high = mid - 1
  }
  const cut = chars.slice(0, low).join('').trimEnd() + ELLIPSIS
  return { text: cut, width: Math.min(measureText(cut, fontSize), maxWidth) }
}

/** The pointer, filled with a person's color or an agent's, outlined in white to read on any page. */
function arrow(x: number, y: number, cursor: PresenceCursor): OverlayShape[] {
  const points = arrowPoints(x, y)
  return [
    { type: 'polygon', points, stroke: WHITE, strokeWidth: 2.5 },
    { type: 'polygon', points, fill: css(cursor.color, 1) }
  ]
}

/**
 * A name tag filled with the cursor's color, white on it; an agent's has a sparkle before the
 * name.
 */
function label(
  context: OverlayContext,
  x: number,
  y: number,
  cursor: PresenceCursor
): OverlayShape[] {
  if (!cursor.name) return []
  const name = fitLabel(context.measureText, cursor.name, TAG.fontSize, TAG.maxText)
  const left = x + TAG.left
  const top = y + TAG.top
  const middle = top + TAG.height / 2
  const start = left + TAG.padding
  const isAgent = cursor.kind === 'agent'
  const badge = isAgent ? SPARKLE.radius * 2 + SPARKLE.gap : 0
  const sparkle: OverlayShape = {
    type: 'polygon',
    points: sparklePoints(start + SPARKLE.radius, middle, SPARKLE.radius),
    fill: WHITE
  }
  return [
    {
      type: 'rect',
      x: left,
      y: top,
      width: badge + name.width + TAG.padding * 2,
      height: TAG.height,
      rx: TAG.radius,
      fill: css(cursor.color, 1)
    },
    ...(isAgent ? [sparkle] : []),
    {
      type: 'text',
      x: start + badge,
      y: middle + TAG.drop,
      text: name.text,
      fill: WHITE,
      fontSize: TAG.fontSize
    }
  ]
}

/** One cursor per participant on this page, each with its selection outlined in the same color. */
export function presenceLayer(context: OverlayContext): OverlayShape[] {
  const { panX, panY, zoom } = context.view
  const shapes: OverlayShape[] = []
  for (const cursor of context.overlays.presenceCursors ?? []) {
    const x = cursor.x * zoom + panX
    const y = cursor.y * zoom + panY
    shapes.push(
      ...selectionOutlines(context, cursor),
      ...arrow(x, y, cursor),
      ...label(context, x, y, cursor)
    )
  }
  return shapes
}
