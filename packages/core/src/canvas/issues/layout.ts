import { orderBy } from 'es-toolkit/array'

import type { SceneGraph } from '@kalka/scene-graph'
import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

import {
  ISSUE_EDGE_ARROW,
  ISSUE_MARKER_GAP,
  ISSUE_MARKER_OFFSET,
  ISSUE_MARKER_RING_WIDTH,
  ISSUE_MARKER_VIEWPORT_INSET
} from '#core/constants'
import { createSceneGeometry, type RotationPreview, type ViewportTransform } from '#core/geometry'

import { areClose, bottom, insetBox, placeInside, right, sharedBox } from './boxes'
import { layoutEdgePins, lookTowards, type DistantIssue } from './edge-pins'
import { issueSeverityRank, markerSize, type MeasureLabel } from './label'
import { markerTarget } from './target'
import type { DesignIssueMarker, PlacedIssueMarker } from './types'

/** The canvas on screen, with how much of its top and left the rulers cover. */
export interface IssueMarkerView extends ViewportTransform, Size {
  insetTop: number
  insetLeft: number
}

export interface IssueMarkerLayoutOptions {
  pageId: string
  view: IssueMarkerView
  preview?: RotationPreview | null
  /** Layers left unmarked because a marker would cover their edit, such as text being typed. */
  suppressedIds?: ReadonlySet<string>
  /** Interface floating over the canvas, such as a toolbar, which edge pins stay clear of. */
  obstacles?: readonly Rect[]
  measureText: MeasureLabel
}

/** Room for a pin at the edge of the view: its ring and the arrow it points with. */
const EDGE_INSET = ISSUE_MARKER_VIEWPORT_INSET + ISSUE_EDGE_ARROW + 2 * ISSUE_MARKER_RING_WIDTH

interface SeenIssue {
  marker: DesignIssueMarker
  /** The top right corner of the layer. */
  corner: Vector
}

/** Puts markers just off their layers' corners, joining those that would overlap. */
function layoutSeen(
  issues: readonly SeenIssue[],
  area: Rect,
  measure: MeasureLabel
): PlacedIssueMarker[] {
  const place = ({ x, y }: Vector, count: number): Rect => {
    const size = markerSize(count, measure)
    const top = y - ISSUE_MARKER_OFFSET - size.height
    return placeInside(area, x + ISSUE_MARKER_OFFSET, top, size)
  }
  const placed: PlacedIssueMarker[] = []
  // The worst goes first, so a marker never covers one that is worse or takes its color away.
  const worstFirst = orderBy(
    issues,
    [
      ({ marker }) => issueSeverityRank(marker.severity),
      ({ corner }) => corner.y,
      ({ corner }) => corner.x
    ],
    ['desc', 'asc', 'desc']
  )
  for (const { marker, corner } of worstFirst) {
    const { nodeId, severity, count } = marker
    const rect = place(corner, count)
    const joined = placed.find((other) => areClose(other.rect, rect, ISSUE_MARKER_GAP))
    if (!joined) {
      placed.push({ key: nodeId, nodeIds: [nodeId], severity, count, rect, anchor: corner })
      continue
    }
    joined.nodeIds.push(nodeId)
    joined.count += count
    joined.rect = place(joined.anchor, joined.count)
  }
  return placed
}

/**
 * Places the markers of a page's issues on screen: at the top right corner of each layer in
 * view, and at the edge of the view for the others. A marker drawn over others comes first.
 */
export function layoutIssueMarkers(
  graph: SceneGraph,
  markers: readonly DesignIssueMarker[],
  { pageId, view, preview, suppressedIds, obstacles = [], measureText }: IssueMarkerLayoutOptions
): PlacedIssueMarker[] {
  const { insetLeft, insetTop, width, height } = view
  const inView = {
    x: insetLeft,
    y: insetTop,
    width: Math.max(0, width - insetLeft),
    height: Math.max(0, height - insetTop)
  }
  const edge = insetBox(inView, EDGE_INSET)
  const geometry = createSceneGeometry(graph, preview)
  const seen: SeenIssue[] = []
  const distant: DistantIssue[] = []
  for (const marker of markers) {
    const node = suppressedIds?.has(marker.nodeId) ? undefined : graph.getNode(marker.nodeId)
    const target = node && marker.count > 0 && markerTarget(graph, node, pageId, geometry, view)
    if (!target) continue
    if (sharedBox(target, inView)) {
      seen.push({ marker, corner: { x: right(target), y: target.y } })
    } else {
      const middle = { x: target.x + target.width / 2, y: target.y + target.height / 2 }
      distant.push({ marker, ...lookTowards(edge, middle) })
    }
  }
  const area = {
    x: insetLeft + ISSUE_MARKER_VIEWPORT_INSET,
    y: insetTop + ISSUE_MARKER_VIEWPORT_INSET,
    width: width - insetLeft - 2 * ISSUE_MARKER_VIEWPORT_INSET,
    height: height - insetTop - 2 * ISSUE_MARKER_VIEWPORT_INSET
  }
  return [
    ...layoutSeen(seen, area, measureText),
    ...layoutEdgePins(distant, edge, obstacles, measureText)
  ]
}

/** The marker at a point of the screen: the first placed, which is drawn over the others. */
export function hitTestIssueMarkers(
  placed: readonly PlacedIssueMarker[],
  x: number,
  y: number
): PlacedIssueMarker | null {
  const isUnder = ({ rect }: PlacedIssueMarker) =>
    x >= rect.x && y >= rect.y && x <= right(rect) && y <= bottom(rect)
  return placed.find(isUnder) ?? null
}
