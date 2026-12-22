import type { DerivedSymbolOverride } from '#fig/instance-overrides/types'

import type { GUID } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import {
  getInstanceOverride,
  ownsSlotContent,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

type FindGuid = (id: string) => GUID | undefined

/** The layer that one in an instance stands for, which the instance may have changed. */
export function sourceOf(
  graph: SceneGraph,
  instance: SceneNode,
  layer: SceneNode
): SceneNode | undefined {
  const { instanceOverrides, id } = instance
  const changed = getInstanceOverride(instanceOverrides, id, layer.id, 'sourceComponentId')
  const source = typeof changed === 'string' ? changed : layer.componentId
  return source ? graph.getNode(source) : undefined
}

/**
 * The instance a layer is a copy in, whose layers have no records of their own. Main components
 * and the content of slots have some wherever they are.
 */
function instanceCopying(graph: SceneGraph, layer: SceneNode): SceneNode | undefined {
  let part = layer
  while (part.type !== 'COMPONENT' && part.parentId) {
    const parent = graph.getNode(part.parentId)
    if (!parent || parent.type === 'INSTANCE') return parent
    if (ownsSlotContent(graph, parent)) return undefined
    part = parent
  }
  return undefined
}

/**
 * The GUID that finds a layer among those of an instance's component. A layer
 * that stands for one of another instance, as those of a component made of instances do, is
 * followed until there is a record to name.
 */
function guidInInstance(
  graph: SceneGraph,
  instance: SceneNode,
  layer: SceneNode,
  findGuid: FindGuid
): GUID | undefined {
  const followed = new Set<SceneNode>()
  let source = sourceOf(graph, instance, layer)
  while (source && !followed.has(source)) {
    const holder = instanceCopying(graph, source)
    if (!holder) return findGuid(source.id)
    followed.add(source)
    source = sourceOf(graph, holder, source)
  }
  return undefined
}

/**
 * How overrides find a layer from the instance that owns them: by its component for the instance
 * itself, else through every instance around the layer. Undefined for a layer elsewhere.
 */
export function pathInInstance(
  graph: SceneGraph,
  owner: SceneNode,
  layer: SceneNode,
  findGuid: FindGuid
): GUID[] | undefined {
  if (layer.id === owner.id && owner.componentId) {
    const guid = findGuid(owner.componentId)
    return guid && [guid]
  }
  const steps = [layer]
  let around = layer.parentId
  while (around !== owner.id) {
    const parent = around ? graph.getNode(around) : undefined
    if (!parent) return undefined
    if (parent.type === 'INSTANCE') steps.unshift(parent)
    around = parent.parentId
  }
  const path: GUID[] = []
  let instance = owner
  for (const step of steps) {
    const guid = guidInInstance(graph, instance, step, findGuid)
    if (!guid) return undefined
    path.push(guid)
    instance = step
  }
  return path
}

/**
 * Where an instance's layers are and how big, which Figma draws it from until something changes.
 * It goes over what the file had derived for the same layers, and claims nothing: a layer still
 * follows its component. The content of the instance's own slots is written as layers instead.
 */
export function snapshotInstanceGeometry(
  graph: SceneGraph,
  owner: SceneNode,
  findGuid: FindGuid,
  retained: DerivedSymbolOverride[],
  geometry: (node: SceneNode) => Pick<DerivedSymbolOverride, 'size' | 'transform'>
): DerivedSymbolOverride[] {
  const elsewhere: DerivedSymbolOverride[] = []
  const derived = new Map<string, DerivedSymbolOverride>()
  const put = (path: string, values: DerivedSymbolOverride) =>
    derived.set(path, { ...derived.get(path), ...values })
  for (const saved of retained) {
    const path = saved.guidPath?.guids?.map(guidToString).join('/')
    if (path) put(path, saved)
    else elsewhere.push(saved)
  }

  const written = new Set<string>()
  const visit = (parent: SceneNode, instance: SceneNode, around: GUID[]): void => {
    for (const layer of graph.getChildren(parent.id)) {
      const guid = guidInInstance(graph, instance, layer, findGuid)
      if (!guid)
        throw new Error(`Missing instance geometry address for ${layer.id} under ${owner.id}`)
      const guids = [...around, guid]
      const path = guids.map(guidToString).join('/')
      if (written.has(path))
        throw new Error(`Ambiguous instance geometry address ${path} under ${owner.id}`)
      written.add(path)
      put(path, { guidPath: { guids }, ...geometry(layer) })
      if (ownsSlotContent(graph, layer)) continue
      if (layer.type === 'INSTANCE') visit(layer, layer, guids)
      else visit(layer, instance, around)
    }
  }
  visit(owner, owner, [])
  return [...elsewhere, ...derived.values()]
}
