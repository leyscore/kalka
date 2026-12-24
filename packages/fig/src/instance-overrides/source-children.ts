import { sortBy } from 'es-toolkit/array'

import { setInstanceOverride, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import type { MaterializedInstance } from './materialize-instance'
import { followPath, LostStep, occurrences } from './occurrence/path'
import type { InstanceOccurrence } from './occurrence/types'

/** A component as it was read, with the layers it became. */
export interface MaterializedComponentOccurrence {
  occurrence: InstanceOccurrence
  materialized: MaterializedInstance
}

type Components = ReadonlyMap<string, MaterializedComponentOccurrence>
type Match = [layer: InstanceOccurrence, original: InstanceOccurrence]

/**
 * The layers in an instance, or in one that shows the same component, each with the layer of the
 * component it comes from. The layers in a layer follow it, unless `entersInto` refuses.
 */
function* matchLayers(
  shown: InstanceOccurrence,
  component: InstanceOccurrence,
  entersInto: (...match: Match) => boolean
): Generator<Match> {
  const originals = new Map<string, InstanceOccurrence>()
  for (const original of component.children) {
    const { sourceId } = original
    if (originals.has(sourceId)) throw new Error(`Ambiguous source child ${sourceId}`)
    originals.set(sourceId, original)
  }
  for (const layer of shown.children) {
    const original = originals.get(layer.sourceId)
    if (!original) throw new Error(`Missing source child ${layer.sourceId}`)
    yield [layer, original]
    if (entersInto(layer, original)) yield* matchLayers(layer, original, entersInto)
  }
}

/**
 * Leaves out of an instance not yet built the layers deleted from its component since the file
 * was opened, with what it changes on them, and puts the others in the order the component has
 * them in now.
 */
export function reconcileOccurrenceStructure(
  root: InstanceOccurrence,
  graph: SceneGraph,
  components: Components
): void {
  const { mainComponentId } = root
  if (mainComponentId === null) {
    for (const child of root.children) reconcileOccurrenceStructure(child, graph, components)
    return
  }
  const component = components.get(mainComponentId)
  if (!component) throw new Error(`Missing component occurrence ${mainComponentId}`)
  const { nodes, root: main } = component.materialized
  // One moved elsewhere in the component keeps its place, with what the instance changes on it,
  // until the sync that follows moves it.
  const isMoved = ({ id }: SceneNode): boolean => graph.isDescendant(id, main.id)

  const reconcile = (layer: InstanceOccurrence, original: InstanceOccurrence): void => {
    const node = nodes.get(original)
    const places = new Map(graph.getChildren(node?.id ?? '').map(({ id }, place) => [id, place]))
    const originals = new Map(original.children.map((child) => [child.sourceId, child]))
    const placeOf = ({ sourceId }: InstanceOccurrence): number => {
      const child = nodes.get(originals.get(sourceId) ?? layer)
      if (!child || !graph.getNode(child.id)) return -1
      return places.get(child.id) ?? (isMoved(child) ? places.size : -1)
    }
    layer.children = sortBy(
      layer.children.filter((child) => placeOf(child) !== -1),
      [placeOf]
    )
    for (const child of layer.children) {
      const counterpart = originals.get(child.sourceId)
      // What an instance shows, and what fills a slot, does not come from this component.
      if (!counterpart || child.mainComponentId !== null || child.slotContentId)
        reconcileOccurrenceStructure(child, graph, components)
      else reconcile(child, counterpart)
    }
  }
  reconcile(root, component.occurrence)
  root.propertyClaims = root.propertyClaims.filter(({ path }) => {
    const target = followPath(root, path)
    return !(target instanceof LostStep) || target.found > 0
  })
}

/**
 * The layers a component became, by another read of the component, such as the one that came with
 * a page. A layer deleted since a checkpoint has none, nor have those in it.
 */
export function mapMaterializedComponentNodes(
  root: InstanceOccurrence,
  { occurrence, materialized }: MaterializedComponentOccurrence
): ReadonlyMap<InstanceOccurrence, SceneNode> {
  const nodes = new Map<InstanceOccurrence, SceneNode>()
  const add = (layer: InstanceOccurrence, original: InstanceOccurrence): boolean => {
    const node = materialized.nodes.get(original)
    if (node) nodes.set(layer, node)
    return node !== undefined
  }
  if (!add(root, occurrence)) return nodes
  const isBuilt = (_: InstanceOccurrence, original: InstanceOccurrence): boolean =>
    materialized.nodes.has(original)
  for (const match of matchLayers(root, occurrence, isBuilt)) add(...match)
  return nodes
}

/**
 * Notes on each instance which layer of its component each layer in it follows. A layer in a
 * nested instance follows one of that instance's component, and one of the outer's, as far as
 * nothing was swapped in between.
 */
export function linkInstanceSourceChildren(
  root: InstanceOccurrence,
  { nodes }: MaterializedInstance,
  components: Components
): void {
  const links: Array<Record<'instance' | 'layer' | 'original', SceneNode>> = []
  for (const occurrence of occurrences(root)) {
    const { mainComponentId } = occurrence
    if (mainComponentId === null) continue
    const instance = nodes.get(occurrence)
    const component = components.get(mainComponentId)
    if (!instance || !component) throw new Error(`Missing component ${mainComponentId}`)
    const matches = matchLayers(
      occurrence,
      component.occurrence,
      (layer, original) =>
        !layer.slotContentId && layer.mainComponentId === original.mainComponentId
    )
    for (const [shown, source] of matches) {
      const layer = nodes.get(shown)
      const original = component.materialized.nodes.get(source)
      if (!layer || !original)
        throw new Error(`Missing materialized correspondence for ${shown.sourceId}`)
      links.push({ instance, layer, original })
    }
  }
  // Only once all of them are known to be there.
  for (const { instance, layer, original } of links) {
    const { id, instanceOverrides } = instance
    setInstanceOverride(instanceOverrides, id, layer.id, 'sourceComponentId', original.id)
    if (layer.type === 'INSTANCE' && layer.componentId !== original.componentId)
      setInstanceOverride(instanceOverrides, id, layer.id, 'componentId', layer.componentId)
  }
}

/**
 * The id of the layer that each layer in an instance follows in the nearest component, to give
 * the layers as they are built.
 */
export function mapInstanceSourceChildren(
  root: InstanceOccurrence,
  components: Components
): ReadonlyMap<InstanceOccurrence, string> {
  const ids = new Map<InstanceOccurrence, string>()
  const mapInstance = (instance: InstanceOccurrence, mainComponentId: string): void => {
    const component = components.get(mainComponentId)
    if (!component) throw new Error(`Missing component occurrence ${mainComponentId}`)
    const isOfComponent = (layer: InstanceOccurrence): boolean =>
      layer.mainComponentId === null && !layer.slotContentId
    for (const [layer, original] of matchLayers(instance, component.occurrence, isOfComponent)) {
      const node = component.materialized.nodes.get(original)
      if (!node) throw new Error(`Unmaterialized source child ${original.sourceId}`)
      ids.set(layer, node.id)
      if (!isOfComponent(layer)) mapWithin(layer)
    }
  }
  const mapWithin = (layer: InstanceOccurrence): void => {
    if (layer.mainComponentId !== null) mapInstance(layer, layer.mainComponentId)
    else layer.children.forEach(mapWithin)
  }
  mapWithin(root)
  return ids
}
