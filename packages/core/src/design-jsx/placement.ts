import type { RenderResult } from '@kalka/design-jsx'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { findPageId } from '#core/io/subgraph'
import { computeAllLayouts } from '#core/layout'

/** The width that HTML gets on a page, for its preview as well as what is written. */
export const HTML_PAGE_WIDTH = 1000

/** Where a tool call asks for design JSX to be rendered, under the names its arguments have. */
export interface RenderPlacementInput {
  x?: number
  y?: number
  parent_id?: string
  /** A layer to render in place of, which also gives the parent. */
  replace_id?: string
  insert_index?: number
}

/** The same once found in a document. */
export interface RenderPlacement {
  pageId: string
  parentId: string
  /** Among the parent's children. Without one, the roots go last. */
  insertIndex?: number
  replaceId?: string
  x?: number
  y?: number
}

function findReplaced(graph: SceneGraph, id: string | undefined) {
  if (!id) return undefined
  const layer = graph.getNode(id)
  if (!layer || layer.parentId === null) throw new Error('Render replacement target does not exist')
  return { layer, parentId: layer.parentId }
}

/** The space left between a page's content and a design placed beside it. */
const DESIGN_GAP = 100

/** Where a design with no position of its own goes on a page: right of what is already there. */
function besideContent(graph: SceneGraph, page: SceneNode): Pick<RenderPlacement, 'x' | 'y'> {
  const placed = graph.getChildren(page.id).filter((node) => node.visible)
  if (placed.length === 0) return {}
  return {
    x: Math.max(...placed.map((node) => node.x + node.width)) + DESIGN_GAP,
    y: Math.min(...placed.map((node) => node.y))
  }
}

/**
 * Finds where to render. This comes before anything is drawn, since a layer that is replaced
 * passes on the place it has now.
 */
export function resolveRenderPlacement(
  graph: SceneGraph,
  input: RenderPlacementInput,
  defaultPageId: string
): RenderPlacement {
  const replaced = findReplaced(graph, input.replace_id)
  const parentId = replaced?.parentId ?? input.parent_id ?? defaultPageId
  const parent = graph.getNode(parentId)
  const pageId = parent?.type === 'CANVAS' ? parentId : findPageId(graph, parentId)
  if (!parent || !pageId) throw new Error('Render parent does not belong to a page')

  const insertIndex = replaced ? parent.childIds.indexOf(replaced.layer.id) : input.insert_index
  const isPosition =
    insertIndex === undefined || (Number.isInteger(insertIndex) && insertIndex >= 0)
  if (!isPosition) throw new Error('Render insertion index must be a non-negative integer')
  const unplaced = input.x === undefined && input.y === undefined
  const place =
    replaced?.layer ?? (unplaced && parent.type === 'CANVAS' ? besideContent(graph, parent) : {})
  const { x = place.x, y = place.y } = input
  return { pageId, parentId, insertIndex, replaceId: replaced?.layer.id, x, y }
}

/**
 * Moves the rendered roots to their place and removes what they replace, then lays the page out:
 * only now do the siblings that sizes and positions depend on stand in their final order.
 */
export function finishRenderPlacement(
  graph: SceneGraph,
  results: readonly RenderResult[],
  { pageId, parentId, insertIndex, replaceId }: RenderPlacement
): void {
  if (insertIndex !== undefined)
    results.forEach((root, offset) => graph.reorderChild(root.id, parentId, insertIndex + offset))
  if (replaceId) graph.deleteNode(replaceId)
  computeAllLayouts(graph, pageId)
}
