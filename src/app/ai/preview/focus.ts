import { uniq } from 'es-toolkit/array'

import type { StagedJSXPreview } from '@kalka/core/design-jsx'
import { computeContentBounds } from '@kalka/core/io'
import type { SceneGraph } from '@kalka/scene-graph'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { MAX_OUTLINE } from '@/app/presence/schema'

/** Where a draft is being built, in world coordinates: its newest element, and outlines. */
export interface PreviewFocus {
  cursor: Vector
  outline: Rect[]
}

/** The trailing corner, where content grows, so the agent's name sits beside what it writes. */
export function trailingCorner({ x, y, width, height }: Rect): Vector {
  return { x: x + width, y: y + height }
}

function layerRect(graph: SceneGraph, id: string): Rect[] {
  const box = computeContentBounds(graph, [id])
  if (!box) return []
  return [{ x: box.minX, y: box.minY, width: box.maxX - box.minX, height: box.maxY - box.minY }]
}

/** The source's last element: the end of the chain of last children. */
function newestElement(graph: SceneGraph, rootId: string | undefined): string | undefined {
  let newest: string | undefined
  let next = rootId
  while (next) {
    const layer = graph.getNode(next)
    if (!layer) break
    newest = layer.id
    next = layer.childIds.at(-1)
  }
  return newest
}

/** The cursor at the newest element, and outlines of the JSX and that element. */
export function previewFocus({
  graph,
  renderedIds
}: Pick<StagedJSXPreview, 'graph' | 'renderedIds'>): PreviewFocus | null {
  const newest = newestElement(graph, renderedIds.at(-1))
  if (!newest) return null
  const rect = layerRect(graph, newest).at(0)
  if (!rect) return null
  const outlined = uniq([...renderedIds, newest]).slice(-MAX_OUTLINE)
  return {
    cursor: trailingCorner(rect),
    outline: outlined.flatMap((id) => layerRect(graph, id))
  }
}
