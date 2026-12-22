import type { RenderResult } from '@kalka/design-jsx'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { findPageId } from '#core/io/subgraph'
import { computeAllLayouts } from '#core/layout'

/** How wide HTML written onto a page is laid out, in its preview and once written. */
export const HTML_PAGE_WIDTH = 1000

/** Placement fields shared by the render tool and its speculative preview. */
export interface RenderPlacementInput {
  parent_id?: string
  replace_id?: string
  insert_index?: number
  x?: number
  y?: number
}

export interface RenderPlacement {
  parentId: string
  pageId: string
  replaceId?: string
  insertIndex?: number
  x?: number
  y?: number
}

function validateInsertIndex(index: number | undefined): void {
  if (index !== undefined && (!Number.isInteger(index) || index < 0)) {
    throw new Error('Render insertion index must be a non-negative integer')
  }
}

/**
 * The layer `replace_id` names: by id, or an empty layer by its name on the page, so a frame and
 * the sections that fill its placeholders can be sent together, before the frame's ids are known.
 * A name never reaches a layer that holds something, which only an id may replace.
 */
function replacedLayer(
  graph: SceneGraph,
  reference: string | undefined,
  pageId: string
): SceneNode | undefined {
  if (!reference) return undefined
  return (
    graph.getNode(reference) ??
    graph
      .flattenTree(pageId)
      .map((entry) => entry.node)
      .findLast(
        (node) => node.type === 'FRAME' && node.childIds.length === 0 && node.name === reference
      )
  )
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

/** Resolve before creating nodes: replacement geometry/order must come from the original layout. */
export function resolveRenderPlacement(
  graph: SceneGraph,
  input: RenderPlacementInput,
  defaultPageId: string
): RenderPlacement {
  const replacement = replacedLayer(graph, input.replace_id, defaultPageId)
  if (input.replace_id && !replacement?.parentId)
    throw new Error(
      `No layer has the id "${input.replace_id}", and no empty layer has that name, to replace`
    )
  const parentId = replacement?.parentId ?? input.parent_id ?? defaultPageId
  const parent = graph.getNode(parentId)
  const pageId = parent?.type === 'CANVAS' ? parent.id : findPageId(graph, parentId)
  if (!parent || !pageId) throw new Error('Render parent does not belong to a page')
  const insertIndex = replacement ? parent.childIds.indexOf(replacement.id) : input.insert_index
  validateInsertIndex(insertIndex)
  const unplaced = input.x === undefined && input.y === undefined
  const position =
    replacement ?? (unplaced && parent.type === 'CANVAS' ? besideContent(graph, parent) : {})
  return {
    parentId,
    pageId,
    replaceId: replacement?.id,
    insertIndex,
    x: input.x ?? position.x,
    y: input.y ?? position.y
  }
}

/** Complete hierarchy changes before layout so Fill/Hug and sibling positions use the final order. */
export function finishRenderPlacement(
  graph: SceneGraph,
  results: RenderResult[],
  placement: RenderPlacement
): void {
  if (placement.insertIndex !== undefined) {
    for (const [offset, result] of results.entries()) {
      graph.reorderChild(result.id, placement.parentId, placement.insertIndex + offset)
    }
  }
  if (placement.replaceId) graph.deleteNode(placement.replaceId)
  computeAllLayouts(graph, placement.pageId)
}
