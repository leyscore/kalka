import { cloneNodeProps, SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { reapplyInstanceComponentProperties } from '#core/editor/components/properties'

import { firstVariant, sameVariant, variantsOf } from './definitions'
import {
  copyLibraryTree,
  definitionsUsedBy,
  libraryDependencyRoots,
  relinkCopies,
  type CopiedIds
} from './graph-copy'
import type { ComponentLibraryRevision } from './model'
import { libraryAssetKeyForComponent } from './update'

/** An instance as it is and as an update would make it, side by side in a graph of their own. */
export type LibraryUpdatePreview = {
  graph: SceneGraph
  /** The ids of the two instances. */
  shown: Record<'current' | 'updated', string>
  /** The update has no such variant, so it shows the set's first one. */
  fallback: boolean
}

/** Copies definitions into the preview, and returns the copy of `component`. */
function copyDefinitions(
  source: SceneGraph,
  preview: SceneGraph,
  definitions: readonly SceneNode[],
  component: SceneNode
): string | undefined {
  const page = { graph: preview, id: preview.getPages()[0].id }
  const copied: CopiedIds = new Map()
  for (const { id } of definitions) copyLibraryTree({ graph: source, id }, page, copied)
  relinkCopies(source, preview, copied)
  const copyId = copied.get(component.id)
  if (copyId === undefined) return undefined

  // A variant is looked at without its set, which defines its properties.
  const parent = component.parentId ? source.getNode(component.parentId) : undefined
  const shared = parent?.type === 'COMPONENT_SET' ? parent.componentPropertyDefinitions : []
  preview.updateNode(copyId, {
    componentPropertyDefinitions: [...shared, ...component.componentPropertyDefinitions]
  })
  return copyId
}

/** Puts an instance of `componentId` in the preview with all that was set on `original`. */
function showInstance(preview: SceneGraph, componentId: string, original: SceneNode): string {
  const shown = preview.createInstance(componentId, preview.getPages()[0].id, {
    ...cloneNodeProps(original, componentId),
    x: 0,
    y: 0
  })
  if (!shown) throw new Error('Preview instance could not be created')
  return shown.id
}

/** An instance and the component it shows, which came from a library as `assetKey`. */
function linkedInstance(consumer: SceneGraph, id: string) {
  const instance = consumer.getNode(id)
  const componentId = instance?.type === 'INSTANCE' ? instance.componentId : null
  if (!instance || !componentId) throw new Error('Linked instance not found')
  const component = consumer.getNode(componentId)
  if (!component) throw new Error('Linked component not found')
  const assetKey = libraryAssetKeyForComponent(consumer, componentId)
  if (!assetKey) throw new Error('Linked library asset not found')
  return { instance, component, assetKey }
}

/** Shows what updating an instance to `latest` would do, without touching the document. */
export function createLibraryUpdatePreview(
  consumer: SceneGraph,
  instanceId: string,
  latest: ComponentLibraryRevision
): LibraryUpdatePreview {
  const { instance, component: current, assetKey } = linkedInstance(consumer, instanceId)
  const { assets } = latest.manifest
  const asset = assets.find(({ key }) => key === assetKey)
  const root = asset && latest.graph.getNode(asset.sourceNodeId)
  const variants = root ? variantsOf(latest.graph, root) : []
  const match = sameVariant(current, variants)
  const updated = match ?? firstVariant(variants)
  if (!updated) throw new Error('Updated library component not found')

  const graph = new SceneGraph()
  const currentId = copyDefinitions(consumer, graph, definitionsUsedBy(consumer, current), current)
  if (!currentId) throw new Error('Current preview definition could not be copied')
  // The whole library, as an instance property may swap in any of its components.
  const library = assets.flatMap((each) => libraryDependencyRoots(latest, each))
  const updatedId = copyDefinitions(latest.graph, graph, library, updated)
  if (!updatedId) throw new Error('Updated preview definition could not be copied')

  const shown = {
    current: showInstance(graph, currentId, instance),
    updated: showInstance(graph, updatedId, instance)
  }
  for (const id of Object.values(shown)) reapplyInstanceComponentProperties({ graph }, id)
  for (const id of [currentId, updatedId]) graph.updateNode(id, { internalOnly: true })
  return { graph, shown, fallback: !match }
}
