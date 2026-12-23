import type { Editor } from '@kalka/core/editor'
import { drawnLayers, type SceneNode } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import { layoutGuideLines } from '@kalka/scene-graph/layout-guides'
import Matrix from '@kalka/scene-graph/matrix'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { ExplicitSnapTarget } from '#vue/shared/input/snap'

/** A page's guides cross the whole canvas. */
const PAGE_GUIDE_REACH = 1e6
/** How far off its axis a line may lean before nothing snaps to it. */
const STRAIGHT = 1e-6

/** The guide between two points of a layout grid's line, unless a rotation tilts it. */
function straightLine(a: Vector, b: Vector): ExplicitSnapTarget | null {
  const vertical = Math.abs(b.x - a.x) <= STRAIGHT
  if (!vertical && Math.abs(b.y - a.y) > STRAIGHT) return null
  const [axis, across] = vertical ? (['x', 'y'] as const) : (['y', 'x'] as const)
  return {
    kind: 'layout-guide',
    axis,
    position: a[axis],
    from: Math.min(a[across], b[across]),
    to: Math.max(a[across], b[across])
  }
}

function layoutGridLines(frame: SceneNode, editor: Editor): ExplicitSnapTarget[] {
  if (frame.layoutGrids.length === 0) return []
  const toCanvas = getWorldMatrix(frame, drawnLayers(editor.graph))
  const lines: ExplicitSnapTarget[] = []
  for (const grid of frame.layoutGrids) {
    for (const { axis, position } of layoutGuideLines(frame, grid)) {
      const ends: [Vector, Vector] =
        axis === 'x'
          ? [
              { x: position, y: 0 },
              { x: position, y: frame.height }
            ]
          : [
              { x: 0, y: position },
              { x: frame.width, y: position }
            ]
      const line = straightLine(
        Matrix.mapPoint(toCanvas, ends[0]),
        Matrix.mapPoint(toCanvas, ends[1])
      )
      if (line) lines.push(line)
    }
  }
  return lines
}

/** The lines a layer in `parentId` snaps to: the page's guides, and its frame's layout grids. */
export function explicitSnapTargets(
  parentId: string | null | undefined,
  editor: Editor
): ExplicitSnapTarget[] {
  const guides = editor.graph.getNode(editor.state.currentPageId)?.guides ?? []
  const lines = guides.map(({ axis, position }): ExplicitSnapTarget => ({
    kind: 'canvas-guide',
    axis,
    position,
    from: -PAGE_GUIDE_REACH,
    to: PAGE_GUIDE_REACH
  }))
  const frame = parentId && !editor.isTopLevel(parentId) ? editor.graph.getNode(parentId) : null
  return frame ? [...lines, ...layoutGridLines(frame, editor)] : lines
}
