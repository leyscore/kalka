import type { SceneGraph } from '../index'
import { setInstanceOverride } from '../instance-overrides'
import type { SceneNode } from '../types'

/** A copy of a layer with its layers in it, free to change. */
type LayerTree = SceneNode & { children?: LayerTree[] }

/** Where a swapped instance keeps the component layer it stands for. */
const SOURCE_FIELD = 'sourceComponentId'

function layersOf(tree: LayerTree): LayerTree[] {
  return [tree, ...(tree.children ?? []).flatMap(layersOf)]
}

/** What `source` keeps as its own changes becomes `copy`'s, unless `copy` changed it too. */
function takeOverrides(
  source: SceneNode,
  copy: LayerTree,
  copies: ReadonlyMap<string | null, string>
) {
  const state = copy.instanceOverrides
  const take = (layerId: string, fields: ReadonlyMap<string, unknown>) => {
    const own = layerId === copy.id ? state.self : state.descendants.get(layerId)
    for (const [field, value] of fields)
      if (!own?.has(field))
        setInstanceOverride(state, copy.id, layerId, field, structuredClone(value))
  }
  take(copy.id, source.instanceOverrides.self)
  for (const [sourceId, fields] of source.instanceOverrides.descendants) {
    const layerId = copies.get(sourceId)
    if (layerId) take(layerId, fields)
  }
}

/** The layers that follow the instance's component: all but those inside a swapped instance. */
function followingLayers(instance: LayerTree): LayerTree[] {
  const isSwapped = (layer: LayerTree) =>
    instance.instanceOverrides.descendants.get(layer.id)?.has(SOURCE_FIELD)
  const inside = (layer: LayerTree): LayerTree[] =>
    (layer.children ?? []).flatMap((child) =>
      isSwapped(child) ? [child] : [child, ...inside(child)]
    )
  return [instance, ...inside(instance)]
}

/**
 * An instance inside another copies its component's own instance: a button in a card on the page
 * links to the button in the card component. Copied out of the card, it links to the button's
 * component instead, and what the card changed on it becomes its own changes.
 */
function linkToMainComponent(graph: SceneGraph, instance: LayerTree): void {
  const layers = followingLayers(instance)
  const { descendants } = instance.instanceOverrides
  const seen = new Set<string>()
  for (;;) {
    const source = instance.componentId ? graph.getNode(instance.componentId) : undefined
    if (source?.type !== 'INSTANCE' || seen.has(source.id)) return
    seen.add(source.id)

    const copies = new Map(layers.map((layer) => [layer.componentId, layer.id]))
    for (const layer of layers) {
      const swappedFrom = descendants.get(layer.id)?.get(SOURCE_FIELD)
      const sourceId = typeof swappedFrom === 'string' ? swappedFrom : layer.componentId
      const layerSource = sourceId ? graph.getNode(sourceId) : undefined
      if (!layerSource?.componentId) continue
      if (typeof swappedFrom === 'string') {
        setInstanceOverride(
          instance.instanceOverrides,
          instance.id,
          layer.id,
          SOURCE_FIELD,
          layerSource.componentId
        )
        continue
      }
      if (layerSource.type === 'INSTANCE') takeOverrides(layerSource, layer, copies)
      layer.componentId = layerSource.componentId
    }
  }
}

/** Links the outermost instances of a tree to their main components. */
function linkToMainComponents(graph: SceneGraph, tree: LayerTree): void {
  if (tree.type === 'INSTANCE') linkToMainComponent(graph, tree)
  else for (const child of tree.children ?? []) linkToMainComponents(graph, child)
}

function treeOf(graph: SceneGraph, node: SceneNode): LayerTree {
  return {
    ...node,
    instanceOverrides: structuredClone(node.instanceOverrides),
    children: graph.getChildren(node.id).map((child) => treeOf(graph, child))
  }
}

type LayerChange = Pick<SceneNode, 'componentId' | 'instanceOverrides'>

/** What linking an instance to its main component changes, by layer. */
function mainComponentLinks(graph: SceneGraph, instance: SceneNode): [string, LayerChange][] {
  const tree = treeOf(graph, instance)
  linkToMainComponents(graph, tree)
  return layersOf(tree).flatMap(({ id, componentId, instanceOverrides }) =>
    graph.getNode(id)?.componentId === componentId ? [] : [[id, { componentId, instanceOverrides }]]
  )
}

/** Links an instance that no longer follows the one it was copied from to its main component. */
export function followMainComponent(graph: SceneGraph, instance: SceneNode): void {
  for (const [id, change] of mainComponentLinks(graph, instance)) graph.updateNode(id, change)
}

/** Links the outermost instances of a layer to their main components, as a paste does. */
export function followMainComponents(graph: SceneGraph, layer: SceneNode): void {
  if (layer.type !== 'INSTANCE') {
    for (const child of graph.getChildren(layer.id)) followMainComponents(graph, child)
  } else if (graph.getNode(layer.componentId ?? '')?.type === 'INSTANCE') {
    followMainComponent(graph, layer)
  }
}
