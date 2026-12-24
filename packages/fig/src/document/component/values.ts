import { mapValues } from 'es-toolkit/object'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** The type of each property of the layers a graph has. */
function propertyTypes(graph: SceneGraph): Map<string, string> {
  const definitions = [...graph.nodesSetting('componentPropertyDefinitions')].flatMap(
    (node) => node.componentPropertyDefinitions
  )
  return new Map(definitions.map(({ id, type }) => [id, type]))
}

/**
 * Makes the components that properties of new layers have as values those of the graph, instead
 * of the file's records. `definitionTypes` goes from one load to the next, as a layer can assign
 * a property that came with an earlier page.
 *
 * A layer may share its definitions and assignments with others, so it gets new ones.
 */
export function linkComponentPropertyValues(
  graph: SceneGraph,
  sources: ReadonlyMap<string, string>,
  layers: readonly SceneNode[],
  definitionTypes: Map<string, string> = propertyTypes(graph)
): void {
  const linked = (value: string): string => sources.get(value) ?? value

  for (const { id: layerId, componentPropertyDefinitions: definitions } of layers) {
    for (const { id, type } of definitions) definitionTypes.set(id, type)
    const isLinked = definitions.some(
      ({ type, defaultValue }) => type === 'INSTANCE_SWAP' && sources.has(defaultValue)
    )
    if (!isLinked) continue
    graph.setNodeFieldsRaw(layerId, {
      componentPropertyDefinitions: definitions.map((definition) =>
        definition.type === 'INSTANCE_SWAP'
          ? { ...definition, defaultValue: linked(definition.defaultValue) }
          : definition
      )
    })
  }

  const isSwap = (property: string) => definitionTypes.get(property) === 'INSTANCE_SWAP'
  for (const { id, componentPropertyAssignments: assignments } of layers) {
    const isLinked = Object.entries(assignments).some(
      ([property, value]) => isSwap(property) && sources.has(value)
    )
    if (!isLinked) continue
    graph.setNodeFieldsRaw(id, {
      componentPropertyAssignments: mapValues(assignments, (value, property) =>
        isSwap(property) ? linked(value) : value
      )
    })
  }
}

/** Names the properties a variant has values for, which only its set knows the names of. */
export function resolveVariantPropertyValues(
  graph: SceneGraph,
  layers: readonly SceneNode[]
): void {
  for (const { id, type, parentId, variantPropSpecs } of layers) {
    if (type !== 'COMPONENT' || variantPropSpecs.length === 0) continue
    const set = graph.getNode(parentId ?? '')
    if (set?.type !== 'COMPONENT_SET') continue
    const nameOf = (property: string) =>
      set.componentPropertyDefinitions.findLast((definition) => definition.id === property)?.name
    const values = variantPropSpecs.map(({ propDefId, value }) => [
      nameOf(propDefId) ?? propDefId,
      value
    ])
    graph.updateNode(id, { componentPropertyValues: Object.fromEntries(values) })
  }
}
