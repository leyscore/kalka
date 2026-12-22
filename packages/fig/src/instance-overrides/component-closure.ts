import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { SceneGraph } from '@kalka/scene-graph'

import { componentDependencies } from '../document/component/dependencies'
import { linkComponentPropertyValues } from '../document/component/values'
import { createResourceResolver } from '../document/resource-reference'
import { createOccurrenceInterpreter } from './interpret'
import { materializeInstance } from './materialize-instance'
import { occurrences } from './occurrence/path'
import type { InstanceOccurrence, InterpretInstanceOptions } from './occurrence/types'
import {
  linkInstanceSourceChildren,
  mapInstanceSourceChildren,
  type MaterializedComponentOccurrence
} from './source-children'

/** The components built, by GUID. */
export interface MaterializedComponentClosure extends ReadonlyMap<
  string,
  MaterializedComponentOccurrence
> {
  /** The keys of components on offer in a library, of which the file has no copy. */
  readonly externalPreferredKeys: ReadonlySet<string>
}

/**
 * Builds under a parent every component a layer needs: those shown in it, and those its
 * properties can be set to later.
 */
export function materializeComponentClosure(
  graph: SceneGraph,
  parentId: string,
  records: readonly NodeChange[],
  layer: InstanceOccurrence,
  blobs: Uint8Array[] = [],
  options: InterpretInstanceOptions = {}
): MaterializedComponentClosure {
  const existing = new Set(graph.nodeIds())
  const interpreter = createOccurrenceInterpreter(records)
  const resolve = createResourceResolver(records)
  const externalPreferredKeys = new Set<string>()
  /** Everything named so far. It grows while it is gone through. */
  const named = new Set<string>()
  const components = new Map<string, MaterializedComponentOccurrence>()
  const layerIds = new Map<string, string>()
  const started = new Set<string>()

  const buildAllIn = (root: InstanceOccurrence): void => {
    for (const { properties, mainComponentId } of occurrences(root)) {
      const names = componentDependencies(properties, resolve, (key) =>
        externalPreferredKeys.add(key)
      )
      for (const id of names) named.add(id)
      if (mainComponentId !== null) build(mainComponentId)
    }
  }
  const build = (id: string): void => {
    if (components.has(id)) return
    if (started.has(id)) throw new Error(`Cyclic component dependency ${id}`)
    started.add(id)
    const occurrence = interpreter.component(id, options)
    buildAllIn(occurrence)
    const sourceChildren = mapInstanceSourceChildren(occurrence, components)
    const materialized = materializeInstance(graph, parentId, occurrence, layerIds, {
      blobs,
      sourceChildren
    })
    linkInstanceSourceChildren(occurrence, materialized, components)
    components.set(id, { occurrence, materialized })
    layerIds.set(id, materialized.root.id)
  }

  buildAllIn(layer)
  // A property may offer the component it is of, so these wait until nothing is half built.
  for (const id of named) build(id)
  const added = [...graph.nodeIds()].filter((id) => !existing.has(id))
  linkComponentPropertyValues(
    graph,
    layerIds,
    added.flatMap((id) => graph.getNode(id) ?? [])
  )
  return Object.assign(components, { externalPreferredKeys })
}
