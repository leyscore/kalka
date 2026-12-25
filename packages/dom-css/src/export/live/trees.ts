import type { ControlModel } from '#dom-css/behaviours/controls'
import { layerKey, layerKind, type VariantLayer } from '#dom-css/behaviours/states/layers'
import { variantRules, type ConditionalVariant } from '#dom-css/behaviours/states/rules'
import {
  allElements,
  layersByKey,
  mergeVariant,
  stateElement
} from '#dom-css/behaviours/states/tree'
import type { StateElement } from '#dom-css/behaviours/states/types'
import type { DesignElement, DesignNode } from '#dom-css/types'

import { layerPath } from '@kalka/scene-graph'

import { canBe, conditionsOf, type ArtboardDrawings, type StateDrawing } from './drawings'

/** A control of one artboard, its states folded into one tree. */
export interface ControlTree {
  root: StateElement
  /** The elements it was made of, by the key of their layer. */
  sources: Map<string, DesignElement>
}

/** Where the layer of an element is in its artboard, whatever it draws. */
export const pathOf = ({ key }: StateElement): string => key.split('\0', 1)[0]

/** Finds the element that draws the layer at a path. */
function elementAt({ graph, root }: StateDrawing, rootId: string, path: string) {
  const pending: DesignNode[] = [root]
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (node.type === 'text') continue
    const id = node.sourceSceneNodeId
    if (id && layerPath(graph, rootId, id) === path) return node
    pending.push(...node.children)
  }
  return undefined
}

/** Folds what an artboard draws of a control in each state into one tree, as it is at rest. */
export function controlTree(
  { rootId, controls, states }: ArtboardDrawings,
  control: ControlModel,
  depth: number
): ControlTree | null {
  const sources = new Map<string, DesignElement>()

  const read = (
    graph: StateDrawing['graph'],
    element: DesignElement,
    parentKey: string,
    at = 0
  ) => {
    const { sourceSceneNodeId: id, sourceSceneNode: source, children } = element
    const path = id ? layerPath(graph, rootId, id) : `${parentKey}/~${at}`
    const kind = layerKind(graph, source)
    const isOwn = path === control.path
    // Its own component does not tell its layer apart, and another control's layers are its own.
    const key = isOwn ? path : layerKey(path, kind, element)
    if (!sources.has(key)) sources.set(key, element)
    const layer: VariantLayer = {
      type: 'element',
      key,
      kind,
      name: source?.name ?? element.tagName,
      element,
      children:
        !isOwn && controls.has(path)
          ? []
          : children.map((child, index) =>
              child.type === 'text' ? child : read(graph, child, key, index)
            )
    }
    return layer
  }

  const variants: ConditionalVariant[] = []
  let root: StateElement | null = null
  const hidden = new Set<StateElement>()
  for (const drawing of states) {
    if (drawing.depth !== depth || !canBe(control, drawing)) continue
    const element = elementAt(drawing, rootId, control.path)
    if (!element) continue
    const layer = read(drawing.graph, element, '')
    const conditions = conditionsOf(control, drawing)
    if (root) {
      mergeVariant(root, layer, hidden)
      variants.push({ conditions, layers: layersByKey(layer) })
    } else if (conditions.length === 0) root = stateElement(layer)
  }
  if (!root) return null
  for (const element of allElements(root))
    element.rules = variantRules(element, variants, hidden.has(element))
  return { root, sources }
}
