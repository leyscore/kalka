import { pick } from 'es-toolkit'

import { canCreateInstance, instanceDetachment } from '@kalka/scene-graph'
import type { SceneNode, Vector } from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds, getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'

import { prepareSlotEdits } from '#core/editor/components/slots'
import { restoreSubtree, snapshotSubtree } from '#core/editor/history/subtree'
import type { EditorContext } from '#core/editor/types'

type DefaultInstancePlacement = {
  local: Vector
  world: Vector
}

function defaultInstancePlacement(
  ctx: EditorContext,
  component: SceneNode,
  parentId: string
): DefaultInstancePlacement {
  // A variant's instance goes beside its whole set, not over the variants next to it.
  const set = component.parentId ? ctx.graph.getNode(component.parentId) : undefined
  const beside = set?.type === 'COMPONENT_SET' ? set : component
  const bounds = getAxisAlignedWorldBounds(beside, ctx.graph)
  const world = {
    x: bounds.x + bounds.width + 40,
    y: getAxisAlignedWorldBounds(component, ctx.graph).y
  }
  const parent = ctx.graph.getNode(parentId)
  if (!parent) return { local: world, world }
  const inverse = Matrix.invert(getWorldMatrix(parent, ctx.graph))
  return { local: inverse ? Matrix.mapPoint(inverse, world) : world, world }
}

function alignInstanceWorldBounds(
  ctx: EditorContext,
  instance: SceneNode,
  parentId: string,
  target: Vector
): void {
  const bounds = getAxisAlignedWorldBounds(instance, ctx.graph)
  const worldDelta = { x: target.x - bounds.x, y: target.y - bounds.y }
  const parent = ctx.graph.getNode(parentId)
  const inverse = parent ? Matrix.invert(getWorldMatrix(parent, ctx.graph)) : null
  if (!inverse) {
    ctx.graph.updateNode(instance.id, {
      x: instance.x + worldDelta.x,
      y: instance.y + worldDelta.y
    })
    return
  }
  const origin = Matrix.mapPoint(inverse, { x: 0, y: 0 })
  const delta = Matrix.mapPoint(inverse, worldDelta)
  ctx.graph.updateNode(instance.id, {
    x: instance.x + delta.x - origin.x,
    y: instance.y + delta.y - origin.y
  })
}

export function createComponentInstanceActions(ctx: EditorContext) {
  function createInstance(
    componentId: string,
    x?: number,
    y?: number,
    parentId = ctx.state.currentPageId
  ) {
    const component = ctx.graph.getNode(componentId)
    if (component?.type !== 'COMPONENT') return null
    if (!canCreateInstance(ctx.graph, componentId, parentId)) return null
    if (!prepareSlotEdits(ctx, [parentId])) return null

    const previousSelection = new Set(ctx.state.selectedIds)
    const defaultPlacement = defaultInstancePlacement(ctx, component, parentId)
    const instance = ctx.graph.createInstance(componentId, parentId, {
      x: x ?? defaultPlacement.local.x,
      y: y ?? defaultPlacement.local.y
    })
    if (!instance) return null
    if (x === undefined && y === undefined) {
      alignInstanceWorldBounds(ctx, instance, parentId, defaultPlacement.world)
    }

    const instanceId = instance.id
    ctx.setSelectedIds(new Set([instanceId]))
    // Redo brings back the instance as it was when undone, with its layers' ids, so later steps
    // that edited those layers find them again.
    let removed: { subtree: Map<string, SceneNode>; index: number } | null = null

    ctx.undo.push({
      label: 'Create instance',
      forward: () => {
        const root = removed?.subtree.get(instanceId)
        if (removed && root) {
          restoreSubtree(ctx.graph, root, parentId, removed.subtree)
          ctx.graph.reorderChild(instanceId, parentId, removed.index)
        }
        ctx.setSelectedIds(new Set([instanceId]))
      },
      inverse: () => {
        const index = ctx.graph.getNode(parentId)?.childIds.indexOf(instanceId) ?? -1
        removed = { subtree: snapshotSubtree(ctx.graph, instanceId), index }
        ctx.graph.deleteNode(instanceId)
        ctx.setSelectedIds(new Set(previousSelection))
      }
    })
    return instanceId
  }

  /** Place an instance of a component; claiming a slot it lands in is part of the same undo step. */
  function createInstanceFromComponent(
    componentId: string,
    x?: number,
    y?: number,
    parentId = ctx.state.currentPageId
  ) {
    return ctx.undo.runBatch('Create instance', () => createInstance(componentId, x, y, parentId))
  }

  /** Detaches an instance, and those it sits in, keeping every layer as it shows. */
  function detachInstance(instance: SceneNode | undefined) {
    if (instance?.type !== 'INSTANCE') return
    const { id } = instance
    const after = instanceDetachment(ctx.graph, id)
    const before = new Map<string, Partial<SceneNode>>()
    for (const layerId of after.keys()) {
      const layer = ctx.graph.getNode(layerId)
      if (layer)
        before.set(
          layerId,
          structuredClone(pick(layer, ['type', 'componentId', 'instanceOverrides']))
        )
    }
    const apply = (changes: ReadonlyMap<string, Partial<SceneNode>>) => {
      for (const [layerId, fields] of changes)
        ctx.graph.updateNode(layerId, structuredClone(fields))
      ctx.requestRender()
    }
    ctx.undo.execute({
      label: 'Detach instance',
      forward: () => apply(after),
      inverse: () => apply(before)
    })
    ctx.setSelectedIds(new Set([id]))
  }

  return { createInstanceFromComponent, detachInstance }
}
