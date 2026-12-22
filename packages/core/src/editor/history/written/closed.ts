import type { HTMLSource } from '@kalka/engine'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import {
  disclosedLayers,
  disclosureOf,
  disclosureShowing,
  type PageDisclosure
} from '#core/editor/page-elements/closed'

import { inlineStyleOf } from './element'
import type { StructureChanges } from './structure'

/** What showing or hiding a layer does to the dialog or `<details>` it shows with. */
export interface DisclosureChange {
  disclosure: PageDisclosure
  isOpen: boolean
  /** The layers beside it that show or hide with it. */
  others: SceneNode[]
}

const HIDES_ITSELF = /(?:^|;)\s*display\s*:\s*none/i

/**
 * Showing what a closed element holds opens it, and hiding a dialog closes it: `node` was just
 * shown or hidden. Null when that says nothing of an element around it.
 */
export function disclosureChange(graph: SceneGraph, node: SceneNode): DisclosureChange | null {
  const disclosure = disclosureShowing(graph, node)
  const isOpen = node.visible
  // A popover only opens from a script or a button: one that always shows has a style for it.
  if (!disclosure || disclosure.kind === 'popover' || disclosure.isOpen === isOpen) return null
  // Hiding a part of an open answer leaves the rest.
  if (!isOpen && disclosure.kind === 'details') return null
  const { source } = disclosure
  const others = disclosedLayers(graph, disclosure).filter(
    (layer) =>
      layer.id !== node.id &&
      layer.visible !== isOpen &&
      !(
        layer.writtenElement !== null &&
        HIDES_ITSELF.test(inlineStyleOf(source, layer.writtenElement))
      )
  )
  return { disclosure, isOpen, others }
}

export function writeOpen(source: HTMLSource, element: number, isOpen: boolean): void {
  source.edit({ op: 'attribute', id: element, name: 'open', value: isOpen ? '' : null })
}

/** Whether a closed `<details>` is all that hid a layer that was in `parent`. */
const wasClosedIn = (graph: SceneGraph, layer: SceneNode, parent: SceneNode | undefined) =>
  !layer.visible && parent !== undefined && disclosureOf(graph, parent.id)?.isOpen === false

/**
 * The layers that go out of sight, or come back in, for having come into a closed `<details>` or
 * left one.
 */
export function closedByMove(
  graph: SceneGraph,
  artboard: SceneNode,
  { arrived, moved }: StructureChanges
): SceneNode[] {
  if (!/<details\b/i.test(artboard.written?.html ?? '')) return []
  const originals = new Map<number, SceneNode>()
  for (const { node } of graph.flattenTree(artboard.id))
    if (node.writtenElement !== null && !arrived.has(node.id))
      originals.set(node.writtenElement, node)
  return [...arrived, ...moved.keys()].flatMap((id) => {
    const layer = graph.getNode(id)
    if (!layer?.parentId || arrived.has(layer.parentId)) return []
    const disclosure = disclosureShowing(graph, layer)
    if (disclosure && disclosure.kind !== 'details') return []
    if (disclosure) return disclosure.isOpen !== layer.visible && !disclosure.isOpen ? [layer] : []
    const was = moved.get(id)
    const original = originals.get(layer.writtenElement ?? -1)
    const from = was?.parent ?? (original?.parentId ? graph.getNode(original.parentId) : undefined)
    return wasClosedIn(graph, was?.layer ?? layer, from) ? [layer] : []
  })
}
