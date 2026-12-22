import { ownerVariants } from '#dom-css/behaviours/states/model'
import type { StateElement } from '#dom-css/behaviours/states/types'

import { findLayerByPath, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import type { LayerRole } from './types'

/** What is known so far about the layers of a component being generated. */
export class LayerRoles {
  readonly #roles = new Map<StateElement, LayerRole>()

  of(element: StateElement): Readonly<LayerRole> {
    return this.#roles.get(element) ?? {}
  }

  add(element: StateElement, role: LayerRole): void {
    this.#roles.set(element, { ...this.of(element), ...role })
  }

  entries(): [StateElement, LayerRole][] {
    return [...this.#roles]
  }

  /** The layer a part is drawn by. */
  part(id: string): StateElement | undefined {
    return this.entries().find(([, { part }]) => part === id)?.[0]
  }
}

/** Finds the layers of the document behind the elements all variants of a component share. */
export class VariantLayers {
  readonly #graph: SceneGraph
  readonly #variantIds: string[]
  readonly #restId: string
  readonly #found = new Map<StateElement, SceneNode[]>()

  constructor(graph: SceneGraph, owner: SceneNode, restId: string) {
    this.#graph = graph
    this.#variantIds = ownerVariants(graph, owner).map(({ id }) => id)
    this.#restId = restId
  }

  #find(variantId: string, { key }: StateElement): SceneNode | undefined {
    const [path] = key.split('\0', 1)
    return findLayerByPath(this.#graph, variantId, path)
  }

  /** The layer that each variant has in the element's place, whatever it draws there. */
  at(element: StateElement): SceneNode[] {
    let layers = this.#found.get(element)
    if (!layers) {
      layers = this.#variantIds.flatMap((id) => this.#find(id, element) ?? [])
      this.#found.set(element, layers)
    }
    return layers
  }

  /** The first of those layers to pass a test, looking at rest before anywhere else. */
  first(element: StateElement, test: (layer: SceneNode) => boolean): SceneNode | undefined {
    const atRest = this.#find(this.#restId, element)
    return atRest && test(atRest) ? atRest : this.at(element).find(test)
  }
}
