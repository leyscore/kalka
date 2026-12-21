import type { VariantLayer } from './layers'
import type { StateElement } from './types'

type AnyLayer = VariantLayer | StateElement

function* walk<Layer extends AnyLayer>(root: Layer): Generator<Layer> {
  yield root
  for (const child of root.children) if (child.type === 'element') yield* walk(child as Layer)
}

/** A layer and all those inside it, parents first. */
export function allElements(root: StateElement): StateElement[] {
  return [...walk(root)]
}

/** Finds a variant's layers by key. */
export function layersByKey(root: VariantLayer): Map<string, VariantLayer> {
  return new Map(Array.from(walk(root), (layer) => [layer.key, layer]))
}

/** Starts a shared layer from the look one variant gives it. */
export function stateElement(layer: VariantLayer): StateElement {
  const { key, kind, name, element, children } = layer
  return {
    type: 'element',
    key,
    kind,
    name,
    tagName: element.tagName,
    attrs: { ...element.attrs },
    base: { ...element.inlineStyle },
    rules: [],
    children: children.map((child) => (child.type === 'text' ? child : stateElement(child)))
  }
}

/**
 * Brings the layers that only `variant` draws into the shared tree, each behind the sibling it
 * comes after there. They are hidden at rest, and noted in `hidden` for the rules that show them.
 */
export function mergeVariant(
  shared: StateElement,
  variant: VariantLayer,
  hidden: Set<StateElement>
): void {
  let position = 0
  for (const layer of variant.children) {
    if (layer.type === 'text') continue
    const known = shared.children.findIndex((it) => it.type === 'element' && it.key === layer.key)
    const match = known === -1 ? undefined : shared.children[known]
    if (match?.type === 'element') {
      mergeVariant(match, layer, hidden)
      position = known + 1
      continue
    }
    const added = stateElement(layer)
    for (const element of walk(added)) {
      element.base.display = 'none'
      hidden.add(element)
    }
    shared.children.splice(position, 0, added)
    position += 1
  }
}
