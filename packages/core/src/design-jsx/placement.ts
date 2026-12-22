import type { RenderResult } from '@kalka/design-jsx'
import type { SceneGraph, SceneNode, Vector } from '@kalka/scene-graph'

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
  /** Nobody said where on the page it goes, so it must not cover what is there. */
  unplaced: boolean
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

function visibleOn(graph: SceneGraph, pageId: string): SceneNode[] {
  return graph.getChildren(pageId).filter((node) => node.visible)
}

/** Where a design with no position of its own goes on a page: right of what is already there. */
function besideContent(placed: readonly SceneNode[]): Partial<Vector> {
  if (placed.length === 0) return {}
  return {
    x: Math.max(...placed.map((node) => node.x + node.width)) + DESIGN_GAP,
    y: Math.min(...placed.map((node) => node.y))
  }
}

function overlap(a: SceneNode, b: SceneNode): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/**
 * Moves layers new on a page together off `others`, right of them all. This waits until they are
 * drawn: by then what else was drawn on the page in the meantime is there too. Layers that all have
 * positions of their own stay where they say, even over others.
 */
function moveOff(
  graph: SceneGraph,
  drawn: readonly SceneNode[],
  others: SceneNode[],
  isUnplaced: (node: SceneNode) => boolean
): void {
  if (!drawn.some((node) => isUnplaced(node) && others.some((other) => overlap(node, other))))
    return
  const { x: toX = 0, y: toY = 0 } = besideContent(others)
  const left = Math.min(...drawn.map((node) => node.x))
  const top = Math.min(...drawn.map((node) => node.y))
  for (const { id, x, y } of drawn) graph.updateNode(id, { x: toX + x - left, y: toY + y - top })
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
  const unplaced =
    !replacement && parent.type === 'CANVAS' && input.x === undefined && input.y === undefined
  const position = replacement ?? (unplaced ? besideContent(visibleOn(graph, parentId)) : {})
  return {
    parentId,
    pageId,
    replaceId: replacement?.id,
    insertIndex,
    x: input.x ?? position.x,
    y: input.y ?? position.y,
    unplaced
  }
}

/** Complete hierarchy changes before layout so Fill/Hug and sibling positions use the final order. */
export function finishRenderPlacement(
  graph: SceneGraph,
  results: RenderResult[],
  placement: RenderPlacement,
  /** The document the page is in, when `graph` is a copy with only a part of the page. */
  source = graph
): void {
  if (placement.insertIndex !== undefined) {
    for (const [offset, result] of results.entries()) {
      graph.reorderChild(result.id, placement.parentId, placement.insertIndex + offset)
    }
  }
  if (placement.replaceId) graph.deleteNode(placement.replaceId)
  computeAllLayouts(graph, placement.pageId)
  if (!placement.unplaced) return
  const { pageId, x = 0, y = 0 } = placement
  const ids = new Set(results.map((result) => result.id))
  const drawn = visibleOn(graph, pageId).filter((node) => ids.has(node.id))
  const others = visibleOn(source, pageId).filter((node) => source !== graph || !ids.has(node.id))
  moveOff(graph, drawn, others, (node) => node.x === x && node.y === y)
}

/** Where design JSX is drawn: its layers keep their own positions when the call gives none. */
export function jsxPlacement(placement: RenderPlacement): RenderPlacement {
  return placement.unplaced ? { ...placement, x: undefined, y: undefined } : placement
}
