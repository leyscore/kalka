import { isEqual, mapKeys } from 'es-toolkit'

import { readBehaviour, renameBehaviourProperties, withBehaviour } from '../behaviours/model'
import type { SceneGraph } from '../index'
import { instanceMainComponent } from '../instances/main-component'
import type { SceneNode } from '../types'
import { createComponentPropertyId } from './properties'

type Renamed = ReadonlyMap<string, string>

const NOTHING: Renamed = new Map()

/** Renames the properties a layer follows, and those of the layers it holds. */
function renameReferences(graph: SceneGraph, layer: SceneNode, renamed: Renamed): void {
  const references = layer.componentPropertyReferences.map((reference) => ({
    ...reference,
    propertyId: renamed.get(reference.propertyId) ?? reference.propertyId
  }))
  if (!isEqual(references, layer.componentPropertyReferences))
    graph.updateNode(layer.id, { componentPropertyReferences: references })
  if (layer.type === 'INSTANCE') return
  for (const child of graph.getChildren(layer.id)) renameReferences(graph, child, renamed)
}

/** Gives a component properties of its own; returns the new id of each. */
function renameDefinitions(graph: SceneGraph, component: SceneNode): Renamed {
  const definitions = component.componentPropertyDefinitions
  if (definitions.length === 0) return NOTHING
  const renamed = new Map(definitions.map(({ id }) => [id, createComponentPropertyId()]))
  const rename = (id: string) => renamed.get(id) ?? id
  const behaviour = readBehaviour(component)
  graph.updateNode(component.id, {
    componentPropertyDefinitions: definitions.map((definition) => ({
      ...definition,
      id: rename(definition.id)
    })),
    ...(behaviour && {
      pluginData: withBehaviour(component, renameBehaviourProperties(behaviour, rename))
    })
  })
  for (const child of graph.getChildren(component.id)) renameReferences(graph, child, renamed)
  return renamed
}

/**
 * Gives copied components properties of their own, as Figma does, which copied instances of them
 * follow. With the ids of the original, a copy put inside it had slots an instance could not tell
 * from the original's, so only one of them kept its content in a `.fig` file. A copied variant
 * goes on sharing what its set defines.
 */
export function renewCopiedProperties(graph: SceneGraph, copyIds: Iterable<string>): void {
  const renamed = new Map<string, Renamed>()
  const instances: SceneNode[] = []
  /** A component inside another goes first, so that what follows it is out of the way. */
  const visit = (node: SceneNode): Renamed => {
    if (node.type === 'INSTANCE') {
      instances.push(node)
      return NOTHING
    }
    const inside = graph.getChildren(node.id).flatMap((child) => [...visit(child)])
    const own = renameDefinitions(graph, node)
    const all = new Map([...inside, ...own])
    if (node.type === 'COMPONENT') renamed.set(node.id, all)
    // What a set defines, every variant in it follows.
    if (node.type === 'COMPONENT_SET')
      for (const id of node.childIds) renamed.set(id, new Map([...(renamed.get(id) ?? []), ...own]))
    return all
  }
  for (const id of copyIds) {
    const copy = graph.getNode(id)
    if (!copy) continue
    const isVariant = graph.getNode(copy.parentId ?? '')?.type === 'COMPONENT_SET'
    for (const layer of isVariant ? graph.getChildren(id) : [copy]) visit(layer)
  }
  for (const instance of instances) followRenamed(graph, instance, renamed)
}

/** Renames what an instance assigns, and what its layers follow, where its component was copied. */
function followRenamed(
  graph: SceneGraph,
  instance: SceneNode,
  components: ReadonlyMap<string, Renamed>
): void {
  const renamed = components.get(instanceMainComponent(graph, instance)?.id ?? '')
  for (const layer of graph.getChildren(instance.id)) {
    if (renamed) renameReferences(graph, layer, renamed)
    const visit = (node: SceneNode) => {
      if (node.type === 'INSTANCE') followRenamed(graph, node, components)
      else for (const child of graph.getChildren(node.id)) visit(child)
    }
    visit(layer)
  }
  const { componentPropertyAssignments: assigned } = instance
  if (renamed && Object.keys(assigned).length > 0)
    graph.updateNode(instance.id, {
      componentPropertyAssignments: mapKeys(assigned, (_, id) => renamed.get(id) ?? id)
    })
}
