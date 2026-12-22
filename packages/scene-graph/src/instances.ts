import type { SceneGraph, SceneNode } from './'
import type { NodeCloneMode } from './copy'
import {
  clearInstanceOverrides,
  hasInstanceOverride as hasNodeInstanceOverride,
  setInstanceOverride,
  sourceLayerId
} from './instance-overrides'
import { groupCopyRemovals } from './instances/copies'
import { canCreateInstance } from './instances/cycles'
import { INSTANCE_OVERRIDE_FIELDS, INSTANCE_SYNC_PROPS } from './instances/fields'
import { copyLayersInto, layerAtScale } from './instances/layer-copies'
import { InstanceSync } from './instances/sync'
import { copiedFields } from './instances/synced-fields'
import { detachOwnedSlotContent, restoreOwnedSlotContent } from './slots/frames'
import { closestAround, isInstance } from './tree'

export type { NodeCloneMode } from './copy'
export {
  INSTANCE_FOLLOWED_FIELDS,
  INSTANCE_OVERRIDE_FIELDS,
  INSTANCE_SYNC_FIELDS,
  INSTANCE_SYNC_PROPS,
  INSTANCE_SYNC_TEXT_PROPS
} from './instances/fields'

function findOfType(
  graph: SceneGraph,
  id: string | null,
  type: 'COMPONENT' | 'INSTANCE'
): SceneNode | undefined {
  const node = id ? graph.getNode(id) : undefined
  return node?.type === type ? node : undefined
}

/** The layer that an instance points at, which may be an instance in turn. */
export function getMainComponent(graph: SceneGraph, instanceId: string): SceneNode | undefined {
  const componentId = graph.getNode(instanceId)?.componentId
  return componentId ? graph.getNode(componentId) : undefined
}

export function getInstances(graph: SceneGraph, componentId: string): SceneNode[] {
  return Array.from(graph.instanceIndex.get(componentId) ?? []).flatMap(
    (id) => graph.getNode(id) ?? []
  )
}

/** The nearest instance that a layer is in, or the layer itself if it is one. */
export function findInstanceAncestor(graph: SceneGraph, nodeId: string): SceneNode | undefined {
  return graph.closest(nodeId, isInstance)
}

/** What a component's instances have of it when they are made. */
export function copyInstanceComponentProps(component: SceneNode): Partial<SceneNode> {
  return copiedFields(component, INSTANCE_SYNC_PROPS)
}

export function createInstance(
  graph: SceneGraph,
  componentId: string,
  parentId: string,
  overrides: Partial<SceneNode> = {}
): SceneNode | null {
  const component = findOfType(graph, componentId, 'COMPONENT')
  if (!component || !canCreateInstance(graph, componentId, parentId)) return null
  const instance = graph.createNode('INSTANCE', parentId, {
    name: component.name,
    ...copyInstanceComponentProps(component),
    ...overrides,
    // It was checked that this one can be in the parent, and `overrides` could name another.
    componentId
  })
  copyLayersInto(graph, componentId, instance.id)
  return instance
}

/** Gives an instance made without its layers copies of those of a component. */
export function populateInstanceChildren(
  graph: SceneGraph,
  instanceId: string,
  componentId: string,
  mode?: NodeCloneMode
): void {
  if (findOfType(graph, instanceId, 'INSTANCE'))
    copyLayersInto(graph, componentId, instanceId, mode)
}

/**
 * Notes a swap in the instance around, for its syncs to leave it. The `componentId` of a nested
 * instance said which layer it copies, so that is noted too, now that it says something else.
 */
function noteSwap(graph: SceneGraph, instance: SceneNode, componentId: string): void {
  const outer = closestAround(graph, instance, isInstance)
  if (!outer) return
  const { instanceOverrides } = outer
  const note = (field: string, value: string) =>
    setInstanceOverride(instanceOverrides, outer.id, instance.id, field, value)
  const sourceId = sourceLayerId(outer, instance)
  if (sourceId) note('sourceComponentId', sourceId)
  note('componentId', componentId)
  graph.updateNode(outer.id, { instanceOverrides })
}

export interface SwapInstanceOptions {
  /**
   * Keeps the name of an instance that is called like its component. As in Figma, it otherwise
   * takes the new one's. To show another variant for a while, as a preview does, the name stays,
   * since layers are found by the names on the way to them.
   */
  keepName?: boolean
}

/** Has an instance show another component. It keeps what it changed on itself and its slots. */
export function swapInstanceComponent(
  graph: SceneGraph,
  instanceId: string,
  componentId: string,
  { keepName = false }: SwapInstanceOptions = {}
): void {
  const instance = findOfType(graph, instanceId, 'INSTANCE')
  const component = findOfType(graph, componentId, 'COMPONENT')
  if (!instance || !component) return
  if (instance.parentId && !canCreateInstance(graph, componentId, instance.parentId)) return

  const formerName = getMainComponent(graph, instanceId)?.name ?? instance.name
  const followed = INSTANCE_SYNC_PROPS.filter(
    (field) => !hasNodeInstanceOverride(instance.instanceOverrides, instanceId, instanceId, field)
  )
  const updates = copiedFields(layerAtScale(component, instance.componentScale), followed)
  updates.componentId = componentId
  if (instance.name === formerName && !keepName) updates.name = component.name

  noteSwap(graph, instance, componentId)
  const formerLayers = Array.from(instance.childIds)
  const slotContent = detachOwnedSlotContent(graph, instance)
  for (const id of formerLayers) graph.deleteNode(id)
  graph.updateNode(instanceId, updates)
  copyLayersInto(graph, componentId, instanceId)
  restoreOwnedSlotContent(graph, instance, slotContent)
}

/** The components whose instances are being synced, by graph. */
const syncing = new WeakMap<SceneGraph, Set<string>>()

function syncFrom(graph: SceneGraph, componentId: string, instances: Iterable<SceneNode>): void {
  const component = findOfType(graph, componentId, 'COMPONENT')
  if (!component) return
  const busy = syncing.get(graph) ?? new Set()
  syncing.set(graph, busy)
  // What a sync changes can ask for another one of the same component.
  if (busy.has(componentId)) return
  busy.add(componentId)
  try {
    groupCopyRemovals(graph, (removals) => {
      for (const instance of instances) new InstanceSync(graph, instance).run(component, removals)
    })
  } finally {
    busy.delete(componentId)
  }
}

/** Has the instances of a component follow what changed in it. */
export function syncInstances(graph: SceneGraph, componentId: string): void {
  syncFrom(graph, componentId, getInstances(graph, componentId))
}

/** The same for one instance only. */
export function syncInstance(graph: SceneGraph, instanceId: string): void {
  const instance = findOfType(graph, instanceId, 'INSTANCE')
  if (instance?.componentId) syncFrom(graph, instance.componentId, [instance])
}

/**
 * Syncs the instances of several components, in this order, for one edit: undoing it brings back
 * all the copies that go with it.
 */
export function syncInstancesTogether(graph: SceneGraph, componentIds: Iterable<string>): void {
  groupCopyRemovals(graph, () => {
    for (const componentId of componentIds) syncInstances(graph, componentId)
  })
}

/** Makes an instance a plain frame, with the layers that it has. */
export function detachInstance(graph: SceneGraph, instanceId: string): void {
  const instance = findOfType(graph, instanceId, 'INSTANCE')
  if (!instance) return
  if (instance.componentId) graph.instanceIndex.get(instance.componentId)?.delete(instanceId)
  graph.setNodeFieldsRaw(instanceId, { componentId: null, type: 'FRAME' })
  clearInstanceOverrides(instance.instanceOverrides)
}

/** Whether the instance that a layer is in changed this field of it. */
export function hasInstanceOverride(graph: SceneGraph, nodeId: string, field: string): boolean {
  const instance = findInstanceAncestor(graph, nodeId)
  return (
    instance !== undefined &&
    hasNodeInstanceOverride(instance.instanceOverrides, instance.id, nodeId, field)
  )
}

const OVERRIDE_FIELDS: ReadonlySet<string> = new Set(INSTANCE_OVERRIDE_FIELDS)

/** Notes, in the instance that a layer is in, that these fields of it were changed. */
export function recordInstanceOverride(
  graph: SceneGraph,
  nodeId: string,
  fields: Iterable<string>
): void {
  const instance = findInstanceAncestor(graph, nodeId)
  const changed = Array.from(fields).filter((field) => OVERRIDE_FIELDS.has(field))
  if (!instance || changed.length === 0) return
  const { id, instanceOverrides } = instance
  for (const field of changed) setInstanceOverride(instanceOverrides, id, nodeId, field)
  graph.updateNode(id, { instanceOverrides })
}
