import { isTreeNode, type RenderResult, type TreeNode } from '@kalka/design-jsx'
import type { SceneGraph } from '@kalka/scene-graph'

import {
  finishRenderPlacement,
  jsxPlacement,
  resolveRenderPlacement,
  type RenderPlacement,
  type RenderPlacementInput
} from '#core/design-jsx/placement'
import { renderTree } from '#core/design-jsx/renderer'
import type { PageRef } from '#core/document-refs'
import { extractPageContext, findPageChildId } from '#core/io/subgraph'

/** How many layers around a preview are worth copying to draw it. */
const MAX_COPIED_LAYERS = 1000

/** What an agent asks to have drawn, and where. */
interface PreviewedCall {
  tree: TreeNode
  input: RenderPlacementInput
}

/** A preview laid out in a document of its own, and where the canvas is to show it. */
export interface StagedJSXPreview extends PageRef {
  /** What to draw: the page's child the preview is in, or the roots when they are on the page. */
  nodeIds: string[]
  /** The roots, in the order they are written. */
  renderedIds: string[]
  /** The page's child that the preview is shown instead of. */
  replaceId?: string
  /** Where among the page's children new roots go. */
  insertIndex?: number
}

function* layersFrom(graph: SceneGraph, id: string): Generator<string> {
  yield id
  for (const childId of graph.getNode(id)?.childIds ?? []) yield* layersFrom(graph, childId)
}

function hasMoreLayersThan(limit: number, graph: SceneGraph, rootId: string): boolean {
  let count = 0
  for (const _ of layersFrom(graph, rootId)) if (++count > limit) return true
  return false
}

/** The page's child that rendering changes; undefined when it only adds to the page. */
function changedPageChild(
  graph: SceneGraph,
  { pageId, parentId, replaceId }: RenderPlacement
): string | undefined {
  if (parentId === pageId) return replaceId
  return findPageChildId(graph, parentId) ?? undefined
}

/** The page with only the child that changes, and everything JSX may refer to by name. */
function copyContext(source: SceneGraph, pageId: string, childId: string | undefined): SceneGraph {
  const copy = extractPageContext({ graph: source, pageId, nodeIds: childId ? [childId] : [] })
  // The copy has what its layers use; the new ones may use the rest.
  copy.images = new Map(source.images)
  copy.variables = structuredClone(source.variables)
  copy.variableCollections = structuredClone(source.variableCollections)
  return copy
}

/**
 * Renders a tree the way the render tool would, but in a copy of the part of the page it is for:
 * the whole child of the page, so what is around the new layers lays out with them. Null when
 * that is on another page or too large to copy, or when the tree has nothing to draw.
 */
export async function stageJSXPreview(
  { graph: source, pageId }: PageRef,
  { tree, input }: PreviewedCall,
  signal?: AbortSignal
): Promise<StagedJSXPreview | null> {
  signal?.throwIfAborted()
  const placement = jsxPlacement(resolveRenderPlacement(source, input, pageId))
  if (placement.pageId !== pageId) return null
  const childId = changedPageChild(source, placement)
  if (childId && hasMoreLayersThan(MAX_COPIED_LAYERS, source, childId)) return null

  const graph = copyContext(source, pageId, childId)
  const results: RenderResult[] = []
  // One at a time, so a preview that is out of date stops between roots.
  for (const root of tree.type === '' ? tree.children.filter(isTreeNode) : [tree]) {
    signal?.throwIfAborted()
    results.push(await renderTree(graph, root, placement))
  }
  signal?.throwIfAborted()
  if (results.length === 0) return null
  finishRenderPlacement(graph, results, placement, source)

  const renderedIds = results.map((root) => root.id)
  const isInChild = childId !== undefined && graph.getNode(childId) !== undefined
  return {
    graph,
    pageId,
    nodeIds: isInChild ? [childId] : renderedIds,
    renderedIds,
    replaceId: childId,
    insertIndex: placement.insertIndex
  }
}
