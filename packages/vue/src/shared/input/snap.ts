import type { Editor } from '@kalka/core/editor'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'
import type { SnapGuide } from '@kalka/scene-graph/snap'

import { alignToTargets, nearestLine, type SnapTarget } from '#vue/shared/input/snap/align'

/** Screen pixels within which an edge is pulled to another. */
const SNAP_REACH = 5

/** A guide of the canvas or of a frame's layout grid. */
export interface ExplicitSnapTarget extends SnapGuide {
  kind: 'canvas-guide' | 'layout-guide'
}

/** A line through a point of the path being edited. */
export interface GeometrySnapTarget extends SnapGuide {
  kind: 'geometry'
}

export interface PixelSnapResult {
  delta: Vector
  guides: SnapGuide[]
}

export interface ObjectPixelSnapResult {
  correction: Vector
  guides: SnapGuide[]
}

/**
 * Rounds the top left corner to a whole pixel, at any zoom, as Figma does. No guide is returned,
 * since nothing on the canvas was aligned with.
 */
export function computePixelGridSnap({ x, y }: Rect): PixelSnapResult {
  return { delta: { x: Math.round(x) - x, y: Math.round(y) - y }, guides: [] }
}

/** The axes on which the pixel grid may pull what moves. */
export type PixelGridAxes = Readonly<Record<SnapGuide['axis'], boolean>>

const BOTH_AXES: PixelGridAxes = { x: true, y: true }

/** Guides on the same line become one, long enough for all of them. */
function mergeGuides(guides: readonly SnapGuide[]): SnapGuide[] {
  const lines = new Map<string, SnapGuide>()
  for (const guide of guides) {
    const line = lines.get(`${guide.axis}${guide.position}`)
    if (line) {
      line.from = Math.min(line.from, guide.from)
      line.to = Math.max(line.to, guide.to)
    } else {
      lines.set(`${guide.axis}${guide.position}`, { ...guide })
    }
  }
  return [...lines.values()]
}

/**
 * How far moving bounds go to land on what is near them. On each axis the first of these that is
 * close enough wins: a point of the edited path, a guide, another layer, the pixel grid. The
 * last one counts only on `gridAxes`.
 */
export function resolveObjectPixelSnap(
  movingIds: ReadonlySet<string>,
  bounds: Rect,
  targets: readonly SnapTarget[],
  editor: Editor,
  explicitTargets: readonly ExplicitSnapTarget[] = [],
  geometryTargets: readonly GeometrySnapTarget[] = [],
  gridAxes: PixelGridAxes = BOTH_AXES
): ObjectPixelSnapResult {
  const { objects, pixelGrid } = editor.state.snappingPreferences
  const threshold = snappingThreshold(editor)
  const pixels = pixelGrid ? computePixelGridSnap(bounds).delta : { x: 0, y: 0 }

  const snapAxis = (axis: SnapGuide['axis']) => {
    const line =
      nearestLine(axis, bounds, geometryTargets, threshold) ??
      nearestLine(axis, bounds, explicitTargets, threshold)
    if (line) return line
    const layers = objects ? alignToTargets(axis, bounds, targets, movingIds, threshold) : null
    return layers ?? { delta: gridAxes[axis] ? pixels[axis] : 0, guides: [] }
  }

  const x = snapAxis('x')
  const y = snapAxis('y')
  return {
    correction: { x: x.delta, y: y.delta },
    guides: mergeGuides([...x.guides, ...y.guides])
  }
}

/** A movement on the canvas, measured along the axes of the layer that holds what moves. */
export function worldDeltaToParentLocal(
  delta: Vector,
  parentId: string | null | undefined,
  editor: Editor
): Vector {
  if (!parentId || editor.isTopLevel(parentId)) return delta
  const parent = editor.graph.getNode(parentId)
  const toLocal = parent && Matrix.invert(getWorldMatrix(parent, editor.graph))
  if (!toLocal) return delta
  const from = Matrix.mapPoint(toLocal, { x: 0, y: 0 })
  const to = Matrix.mapPoint(toLocal, delta)
  return { x: to.x - from.x, y: to.y - from.y }
}

/** The editor's state, which editors that only hold a document do not have. */
export function optionalEditorState(editor: Omit<Editor, 'state'> & { state?: Editor['state'] }) {
  return editor.state
}

/** How near, on the canvas, something has to be to catch what moves. */
export function snappingThreshold(editor: Editor): number {
  return SNAP_REACH / Math.max(editor.state.zoom, Number.EPSILON)
}
