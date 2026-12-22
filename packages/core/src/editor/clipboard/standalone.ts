import { setInstanceOverride, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

type Tree = SceneNode & { children?: Tree[] }

/** Where a swapped instance keeps the component layer it stands for. */
const SOURCE_FIELD = 'sourceComponentId'

/** What `source` keeps as its own changes becomes `copy`'s, unless `copy` changed it too. */
function takeOverrides(source: SceneNode, copy: Tree, copies: ReadonlyMap<string | null, string>) {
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
function followingLayers(instance: Tree): Tree[] {
  const isSwapped = (layer: Tree) =>
    instance.instanceOverrides.descendants.get(layer.id)?.has(SOURCE_FIELD)
  const inside = (layer: Tree): Tree[] =>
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
function linkToMainComponent(graph: SceneGraph, instance: Tree): void {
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

/** Links the outermost instances of a copied tree to their main components. */
export function linkCopiedInstances(graph: SceneGraph, tree: Tree): void {
  if (tree.type === 'INSTANCE') linkToMainComponent(graph, tree)
  else for (const child of tree.children ?? []) linkCopiedInstances(graph, child)
}
