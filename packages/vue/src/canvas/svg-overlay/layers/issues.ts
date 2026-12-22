import {
  issueMarkerLabel,
  layoutIssueMarkers,
  type DesignIssueSeverity,
  type PlacedIssueMarker
} from '@kalka/core/canvas'
import { ISSUE_EDGE_ARROW, ISSUE_MARKER_RING_WIDTH } from '@kalka/core/constants'
import type { Color, Rect } from '@kalka/scene-graph/primitives'

import { box, nodeBox, nodesOf, onNodes, pointIn } from '#vue/canvas/svg-overlay/draw'
import { nodeShape, type OverlayContext } from '#vue/canvas/svg-overlay/layers/selection'
import { READOUT } from '#vue/canvas/svg-overlay/look'
import { css, WHITE, type OverlayShape } from '#vue/canvas/svg-overlay/shapes'

/** The layer whose issue is under the pointer or open. */
const HIGHLIGHT = { tint: 0.08, width: 1.5 }

/** Half the base of an edge pin's chevron. */
const EDGE_ARROW_HALF_WIDTH = 4
const MARKER_SHADOW_OFFSET_Y = 1
const MARKER_SHADOW_ALPHA = 0.3
/** SVG shapes cannot blur; the shadow is faked with a soft outer band of this width. */
const MARKER_SHADOW_SPREAD = 1.5
const MARKER_HOVER_HALO = 3
const MARKER_HOVER_HALO_ALPHA = 0.28
/** Baseline below the vertical center for 10px Inter digits and the exclamation mark. */
const MARKER_TEXT_BASELINE = 3.5
const MARKER_FONT_WEIGHT = 700
const TARGET_DASH = 3

const COLORS: Record<DesignIssueSeverity, Color> = {
  error: { r: 0.949, g: 0.282, b: 0.133, a: 1 },
  warning: { r: 1, g: 0.702, b: 0.078, a: 1 },
  info: { r: 0.55, g: 0.55, b: 0.55, a: 1 }
}
const SHADOW = css({ r: 0, g: 0, b: 0, a: MARKER_SHADOW_ALPHA / 2 })
/** Amber needs dark text; red and gray read best with white. */
const ON_WARNING = css({ r: 0, g: 0, b: 0, a: 0.85 })

export function issueSeverityColor(severity: DesignIssueSeverity): Color {
  return COLORS[severity]
}

/** The layer an issue row or marker points at: a tint, its outline, and its minimum size. */
export function issueHighlightLayer(context: OverlayContext): OverlayShape[] {
  const highlight = context.overlays.designIssues?.highlight
  if (!highlight) return []
  const color = COLORS[highlight.severity]
  const stroke = css(color)
  return onNodes(context, nodesOf(context.graph, [highlight.nodeId]), (node) => {
    const shapes = [
      nodeBox(node, { fill: css(color, HIGHLIGHT.tint) }),
      nodeShape(node, { stroke, strokeWidth: HIGHLIGHT.width })
    ]
    // The size it should have at least, around its middle, where it falls short.
    const width = Math.max(node.width, highlight.minSize?.width ?? 0)
    const height = Math.max(node.height, highlight.minSize?.height ?? 0)
    if (width === node.width && height === node.height) return shapes
    const target = { x: (node.width - width) / 2, y: (node.height - height) / 2, width, height }
    const dash = [TARGET_DASH, TARGET_DASH] as const
    return [...shapes, box(target, { stroke, strokeWidth: 1, dash })]
  })
}

export interface IssueViewport {
  /** The page drawn, whose top-level layers end the walk up for a marker's target. */
  pageId: string
  /** The canvas element's size in CSS pixels. */
  width: number
  height: number
}

/**
 * This frame's markers in screen pixels. Keep the result: draw it with `issueLayer` and hit test
 * pointer events against it with `hitTestIssueMarkers`, so the pointer always targets what is
 * drawn. Markers hide while drawing a path and over the layer being edited.
 */
export function issueMarkersLayout(
  { graph, overlays, view, measureText }: OverlayContext,
  { pageId, width, height }: IssueViewport,
  obstacles: readonly Rect[] = [],
  inset: { top: number; left: number } = { top: 0, left: 0 }
): PlacedIssueMarker[] {
  const markers = overlays.designIssues?.markers ?? []
  if (markers.length === 0 || overlays.penState) return []
  const edited = [overlays.editingTextId, overlays.nodeEditState?.nodeId]
  return layoutIssueMarkers(graph, markers, {
    pageId,
    view: { ...view, width, height, insetTop: inset.top, insetLeft: inset.left },
    suppressedIds: new Set(edited.filter((id) => typeof id === 'string')),
    preview: overlays.rotationPreview,
    // Sized by the regular face, so the bold digits keep the room they had.
    measureText: (text) => measureText(text, READOUT.fontSize),
    obstacles
  })
}

/** A box as round as it is tall, grown by some pixels on every side. */
function capsule({ x, y, width, height }: Rect, grow: number, fill: string): OverlayShape {
  const grown = { x: x - grow, y: y - grow, width: width + grow * 2, height: height + grow * 2 }
  return box(grown, { rx: height / 2 + grow, fill })
}

/**
 * The chevron an edge pin points with: a triangle from the pill's border toward the issues,
 * outlined in white like the pill so it reads on any canvas.
 */
function edgeArrow({ rect, direction }: PlacedIssueMarker, fill: string): OverlayShape[] {
  if (!direction) return []
  const center = pointIn(rect)
  // How far the pill's border is from its middle, along the way the arrow points.
  const border = Math.min(
    rect.width / 2 / Math.abs(direction.x),
    rect.height / 2 / Math.abs(direction.y)
  )
  const at = (ahead: number, aside: number) => [
    center.x + direction.x * ahead - direction.y * aside,
    center.y + direction.y * ahead + direction.x * aside
  ]
  const triangle = (reach: number, half: number, paint: string): OverlayShape => ({
    type: 'polygon',
    points: [...at(border + reach, 0), ...at(border - 1, half), ...at(border - 1, -half)],
    fill: paint
  })
  const ring = ISSUE_MARKER_RING_WIDTH
  return [
    triangle(ISSUE_EDGE_ARROW + ring * 2, EDGE_ARROW_HALF_WIDTH + ring, WHITE),
    triangle(ISSUE_EDGE_ARROW, EDGE_ARROW_HALF_WIDTH, fill)
  ]
}

function markerShapes(marker: PlacedIssueMarker, isHovered: boolean): OverlayShape[] {
  const { rect, severity, count } = marker
  const color = COLORS[severity]
  const ring = ISSUE_MARKER_RING_WIDTH
  const under = { ...rect, y: rect.y + MARKER_SHADOW_OFFSET_Y }
  const halo = capsule(rect, ring + MARKER_HOVER_HALO, css(color, MARKER_HOVER_HALO_ALPHA))
  const center = pointIn(rect)
  return [
    capsule(under, ring + MARKER_SHADOW_SPREAD, SHADOW),
    capsule(under, ring, SHADOW),
    ...(isHovered ? [halo] : []),
    ...edgeArrow(marker, css(color)),
    capsule(rect, ring, WHITE),
    capsule(rect, 0, css(color)),
    {
      type: 'text',
      x: center.x,
      y: center.y + MARKER_TEXT_BASELINE,
      text: issueMarkerLabel(count),
      fill: severity === 'warning' ? ON_WARNING : WHITE,
      fontSize: READOUT.fontSize,
      fontWeight: MARKER_FONT_WEIGHT,
      anchor: 'middle'
    }
  ]
}

/** Draws placed markers so the first placed, most severe marker ends up on top. */
export function issueLayer(
  _context: OverlayContext,
  markers: readonly PlacedIssueMarker[],
  hoveredKey: string | null | undefined
): OverlayShape[] {
  return markers.toReversed().flatMap((marker) => markerShapes(marker, marker.key === hoveredKey))
}
