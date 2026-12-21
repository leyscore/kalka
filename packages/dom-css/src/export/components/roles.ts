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
  readonly #found = new Map<StateElement, SceneNode[]>()

  /** `restId` is the variant to look in first. */
  constructor(graph: SceneGraph, owner: SceneNode, restId: string) {
    this.#graph = graph
    const others = ownerVariants(graph, owner).filter(({ id }) => id !== restId)
    this.#variantIds = [restId, ...others.map(({ id }) => id)]
  }

  /** The layer that each variant has in the element's place, whatever it draws there. */
  at(element: StateElement): SceneNode[] {
    let layers = this.#found.get(element)
    if (!layers) {
      const [path] = element.key.split('\0', 1)
      layers = this.#variantIds.flatMap((id) => findLayerByPath(this.#graph, id, path) ?? [])
      this.#found.set(element, layers)
    }
    return layers
  }
}
