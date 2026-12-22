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
  return {
    parentId,
    pageId,
    replaceId: replacement?.id,
    insertIndex,
    x: input.x ?? replacement?.x,
    y: input.y ?? replacement?.y
  }
}

const INHERITED_TEXT_PROPERTY =
  /^(?:color|font(?:-(?:family|size|weight|style|stretch|variant.*|feature-settings|variation-settings))?|line-height|letter-spacing|word-spacing|text-align|text-transform|white-space)$/

/** A value read against its own layer (`1.2em`, `90%`) or the page (`var(--ink)`), not here. */
const CONTEXTUAL_VALUE = /var\(|[\d.](?:em|%)/

/**
 * The text styles HTML written into a layer inherits, from the CSS its frames were written with:
 * a section written after its page reads as it would nested in the page's own HTML.
 */
export function inheritedTextStyle(graph: SceneGraph, parentId: string): Record<string, string> {
  const frames: SceneNode[] = []
  let node = graph.getNode(parentId)
  while (node && node.type !== 'CANVAS') {
    frames.unshift(node)
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  }
  const inherited: Record<string, string> = {}
  for (const frame of frames)
    for (const [property, value] of Object.entries(frame.style)) {
      if (!INHERITED_TEXT_PROPERTY.test(property) || CONTEXTUAL_VALUE.test(value)) continue
      // Set again, a property comes last, so a nearer `font` resets what a farther frame gave.
      Reflect.deleteProperty(inherited, property)
      inherited[property] = value
    }
  return inherited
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
