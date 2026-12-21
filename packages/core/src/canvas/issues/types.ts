import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

export type DesignIssueSeverity = 'info' | 'warning' | 'error'

interface LayerIssue {
  nodeId: string
  severity: DesignIssueSeverity
}

/** What a layer's marker tells: how many issues it has and how bad the worst one is. */
export interface DesignIssueMarker extends LayerIssue {
  count: number
}

/** The layer looked at from its marker or from a row of the issues panel. */
export interface DesignIssueHighlight extends LayerIssue {
  /** The size the layer should at least have, outlined around it. */
  minSize?: Size
}

export interface DesignIssueOverlay {
  highlight: DesignIssueHighlight | null
  /** The marked layers, none while markers are turned off. */
  markers: readonly DesignIssueMarker[]
  /** The `key` of the marker under the pointer. */
  hoveredMarkerKey: string | null
}

/** A marker on screen, which stands for every marked layer around it. */
export interface PlacedIssueMarker extends Omit<DesignIssueMarker, 'nodeId'> {
  /** Names the marker for as long as the same layer leads it, so hovering outlasts a layout. */
  key: string
  /** The layers it stands for, the one that leads it first. */
  nodeIds: string[]
  rect: Rect
  /** The point of the layer or of the view's edge it is attached to. */
  anchor: Vector
  /**
   * Points a marker at the edge of the view to the issues it stands for, which are out of sight:
   * a unit vector from the middle of the view. Its layers are then the most severe first, and
   * the nearest first among those.
   */
  direction?: Vector
}
