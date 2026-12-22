import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { getAxisAlignedBoundsInParent } from '@kalka/scene-graph/coordinate'

import { prepareSlotEdits } from '#core/editor/components/slots'
import type { TreePlace } from '#core/editor/history/place'
import { drawingHolding } from '#core/editor/page-elements/drawings'
import type { EditorContext } from '#core/editor/types'

import { placesOf, returnToPlaces } from './places'
import { nextNumberedName } from './rename'
import { sharedParent } from './selection'

/** The layers that can be made around others: their name, and whether the canvas numbers it. */
const CONTAINERS = {
  GROUP: { name: 'Group', numbered: true },
  FRAME: { name: 'Frame', numbered: true },
  COMPONENT: { name: 'Component', numbered: true },
  COMPONENT_SET: { name: 'Component Set', numbered: false },
  BOOLEAN_OPERATION: { name: 'Boolean', numbered: false }
} as const

export type ContainerType = keyof typeof CONTAINERS

/** Sibling layers bottom to top, whatever order they were selected in. */
export function inStackOrder(graph: SceneGraph, layers: readonly SceneNode[], parentId: string) {
  const stack = new Map(graph.getNode(parentId)?.childIds.map((id, index) => [id, index]))
  const level = (layer: SceneNode) => stack.get(layer.id) ?? -1
  return layers.toSorted((a, b) => level(a) - level(b))
}

/**
 * Puts sibling layers, in the order given, in a new container that spans them; on the canvas they
 * stay where they are. `look` sets the container's other fields.
 */
export function enclose(
  graph: SceneGraph,
  type: ContainerType,
  layers: readonly SceneNode[],
  { parentId, index }: TreePlace,
  look: Partial<SceneNode> = {}
): SceneNode {
  const box = getAxisAlignedBoundsInParent(layers, parentId, graph)
  const plain = { name: CONTAINERS[type].name, fills: [], ...box }
  const container = graph.createNode(type, parentId, { ...plain, ...look })
  for (const { id } of layers) graph.reparentNode(id, container.id)
  if (index !== undefined) graph.insertChildAt(container.id, parentId, index)
  return container
}

/**
 * Encloses layers in the order they are stacked. The plugin API's `group`, `combineAsVariants`,
 * `createComponentFromNode` and boolean operations share it with the editor's commands.
 */
export function wrapNodes(
  graph: SceneGraph,
  type: ContainerType,
  layers: readonly SceneNode[],
  spot: TreePlace,
  look?: Partial<SceneNode>
): SceneNode {
  return enclose(graph, type, inStackOrder(graph, layers, spot.parentId), spot, look)
}

/**
 * Where Figma's canvas commands put a container made from siblings: in the place of the topmost,
 * counted without the ones that go into it.
 */
export function spotOfTopmost(parent: SceneNode, layers: readonly SceneNode[]) {
  const top = layers.reduce((index, { id }) => Math.max(index, parent.childIds.indexOf(id)), -1)
  return { parentId: parent.id, index: top + 1 - layers.length }
}

/**
 * The spot for a container around these layers, or null when they are not siblings or sit in the
 * locked part of an instance.
 */
export function wrapSpot(ctx: EditorContext, layers: readonly SceneNode[]) {
  const parentId = sharedParent(ctx, layers)
  if (!parentId || !prepareSlotEdits(ctx, [parentId])) return null
  const parent = ctx.graph.getNode(parentId)
  return parent ? spotOfTopmost(parent, layers) : null
}

/**
 * Runs a command that puts layers in a new container, and selects it, as one undo step. `make`
 * makes the container; to redo, it gets the one the undo took away, to make that one again.
 * `beforeRelease` runs first on undo.
 */
export function recordWrap(
  ctx: EditorContext,
  label: string,
  layers: readonly SceneNode[],
  make: (removed?: Partial<SceneNode>) => SceneNode,
  beforeRelease?: () => void
): string {
  const selection = new Set(ctx.state.selectedIds)
  const places = placesOf(ctx.graph, layers)
  const container = make()
  const { id } = container
  const select = () => ctx.setSelectedIds(new Set([id]))
  let inside: ReturnType<typeof placesOf> = []
  select()
  ctx.undo.push({
    label,
    forward: () => {
      make({ ...container, id, childIds: [] })
      // Auto layout may have moved the container since it was made, away from its layers' places.
      for (const { id: layer, x, y } of inside) ctx.graph.updateNode(layer, { x, y })
      select()
    },
    inverse: () => {
      inside = placesOf(ctx.graph, ctx.graph.getChildren(id))
      beforeRelease?.()
      returnToPlaces(ctx.graph, places, id)
      ctx.setSelectedIds(new Set(selection))
    }
  })
  return id
}

/**
 * The canvas's wrapping commands; returns the container, or null when these cannot be wrapped.
 * An SVG has groups, and neither frames nor components.
 */
export function wrapSelectionInContainer(
  ctx: EditorContext,
  wanted: ContainerType,
  layers: readonly SceneNode[],
  look?: Partial<SceneNode>
): string | null {
  const spot = wrapSpot(ctx, layers)
  if (!spot) return null
  const isDrawn = drawingHolding(ctx.graph, spot.parentId) !== null
  if (isDrawn && wanted !== 'GROUP' && wanted !== 'FRAME') return null
  const type = isDrawn ? 'GROUP' : wanted
  const { name: base, numbered } = CONTAINERS[type]
  // As in Figma, "Group 1", then "Group 2".
  const name = numbered ? nextNumberedName(ctx.graph, spot.parentId, base) : base
  const ordered = inStackOrder(ctx.graph, layers, spot.parentId).map((layer) => layer.id)
  return recordWrap(ctx, `Create ${base.toLowerCase()}`, layers, (removed) => {
    const present = ordered.flatMap((id) => ctx.graph.getNode(id) ?? [])
    return enclose(ctx.graph, type, present, spot, removed ?? { name, ...look })
  })
}
