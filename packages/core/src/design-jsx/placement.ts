import type { RenderResult } from '@kalka/design-jsx'
import type { SceneGraph, SceneNode, Vector } from '@kalka/scene-graph'

import { findPageId } from '#core/io/subgraph'
import { computeAllLayouts } from '#core/layout'

/** The width that HTML gets on a page, for its preview as well as what is written. */
export const HTML_PAGE_WIDTH = 1000

/** Where a tool call asks for design JSX to be rendered, under the names its arguments have. */
export interface RenderPlacementInput {
  x?: number
  y?: number
  parent_id?: string
  /** A layer to render in place of, by id or placeholder name, which also gives the parent. */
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
  /** Nobody said where on the page it goes, so it must not cover what is there. */
  unplaced: boolean
}

/** Whether a layer is an empty frame with this name, such as an agent leaves for a section. */
const isPlaceholder = ({ type, childIds, name }: SceneNode, named: string) =>
  type === 'FRAME' && childIds.length === 0 && name === named

/**
 * The layer to replace: by id, or a placeholder of the page by name, so that a frame and the
 * sections that fill it can be sent together, before the frame has ids to give. Only an id can
 * replace a layer that holds something.
 */
function findReplaced(graph: SceneGraph, reference: string | undefined, pageId: string) {
  if (!reference) return undefined
  const layer =
    graph.getNode(reference) ??
    graph.flattenTree(pageId).findLast(({ node }) => isPlaceholder(node, reference))?.node
  if (!layer || layer.parentId === null)
    throw new Error(
      `No layer has the id "${reference}", and no empty layer has that name, to replace`
    )
  return { layer, parentId: layer.parentId }
}

/** The space left between a page's content and a design placed beside it. */
const DESIGN_GAP = 100

/** The place right of `placed`, level with the top of it. */
function beside(placed: readonly SceneNode[]): Vector {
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
  const place = beside(others)
  const left = Math.min(...drawn.map((node) => node.x))
  const top = Math.min(...drawn.map((node) => node.y))
  for (const { id, x, y } of drawn)
    graph.updateNode(id, { x: place.x + x - left, y: place.y + y - top })
}

function visibleOn(graph: SceneGraph, pageId: string): SceneNode[] {
  return graph.getChildren(pageId).filter((node) => node.visible)
}

const isPlaced = ({ x, y }: RenderPlacementInput) => x !== undefined || y !== undefined

/** Where a design that says no position is expected to go: beside what the page has. */
function freePlace(graph: SceneGraph, pageId: string): Partial<Vector> {
  const placed = visibleOn(graph, pageId)
  return placed.length > 0 ? beside(placed) : {}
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
  const replaced = findReplaced(graph, input.replace_id, defaultPageId)
  const parentId = replaced?.parentId ?? input.parent_id ?? defaultPageId
  const parent = graph.getNode(parentId)
  const pageId = parent?.type === 'CANVAS' ? parentId : findPageId(graph, parentId)
  if (!parent || !pageId) throw new Error('Render parent does not belong to a page')

  const insertIndex = replaced ? parent.childIds.indexOf(replaced.layer.id) : input.insert_index
  const isPosition =
    insertIndex === undefined || (Number.isInteger(insertIndex) && insertIndex >= 0)
  if (!isPosition) throw new Error('Render insertion index must be a non-negative integer')
  const unplaced = !replaced && parent.type === 'CANVAS' && !isPlaced(input)
  const place = replaced?.layer ?? (unplaced ? freePlace(graph, parentId) : input)
  const { x = place.x, y = place.y } = input
  return { pageId, parentId, insertIndex, replaceId: replaced?.layer.id, x, y, unplaced }
}

const INHERITED_TEXT_PROPERTY =
  /^(?:--.+|color|font(?:-(?:family|size|weight|style|stretch|variant.*|feature-settings|variation-settings))?|line-height|letter-spacing|word-spacing|text-align|text-transform|white-space)$/

/** A size relative to its own layer's font, which the layer that inherits it does not have. */
const RELATIVE_TO_FONT = /[\d.](?:em|%)/

/**
 * The text styles and variables that HTML written into a layer inherits, from the CSS its frames
 * were written with. A section written after its page then reads as it would nested in the page's
 * own HTML.
 */
export function inheritedTextStyle(graph: SceneGraph, parentId: string): Record<string, string> {
  const inherited: Record<string, string> = {}
  const frame = graph.getNode(parentId)
  if (!frame || frame.type === 'CANVAS') return inherited
  if (frame.parentId) Object.assign(inherited, inheritedTextStyle(graph, frame.parentId))
  for (const [property, value] of Object.entries(frame.style)) {
    if (!INHERITED_TEXT_PROPERTY.test(property) || RELATIVE_TO_FONT.test(value)) continue
    // Written again it goes last, so a nearer `font` resets what a farther frame gave.
    Reflect.deleteProperty(inherited, property)
    inherited[property] = value
  }
  return inherited
}

/**
 * Moves the rendered roots to their place and removes what they replace, then lays the page out:
 * only now do the siblings that sizes and positions depend on stand in their final order.
 */
export function finishRenderPlacement(
  graph: SceneGraph,
  results: readonly RenderResult[],
  { pageId, parentId, insertIndex, replaceId, unplaced, x = 0, y = 0 }: RenderPlacement,
  /** The document the page is in, when `graph` is a copy with only a part of the page. */
  source = graph
): void {
  if (insertIndex !== undefined)
    results.forEach((root, offset) => graph.reorderChild(root.id, parentId, insertIndex + offset))
  if (replaceId) graph.deleteNode(replaceId)
  computeAllLayouts(graph, pageId)
  if (!unplaced) return
  const ids = new Set(results.map((root) => root.id))
  const drawn = visibleOn(graph, pageId).filter((node) => ids.has(node.id))
  const others = visibleOn(source, pageId).filter((node) => source !== graph || !ids.has(node.id))
  moveOff(graph, drawn, others, (node) => node.x === x && node.y === y)
}

/** Where design JSX is drawn: its layers keep their own positions when the call gives none. */
export function jsxPlacement(placement: RenderPlacement): RenderPlacement {
  return placement.unplaced ? { ...placement, x: undefined, y: undefined } : placement
}
