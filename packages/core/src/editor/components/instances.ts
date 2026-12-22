import { pick } from 'es-toolkit'

import {
  canCreateInstance,
  instanceDetachment,
  type SceneNode,
  type Vector
} from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds, getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'

import { prepareSlotEdits } from '#core/editor/components/slots'
import { restoreSubtree, snapshotSubtree } from '#core/editor/history/subtree'
import type { EditorContext } from '#core/editor/types'

/** Space between a component and an instance placed beside it. */
const GAP = 40

/** The top left corner, on the page, of an instance beside its component. */
function placeBeside({ graph }: EditorContext, component: SceneNode): Vector {
  // A variant's instance goes beside its whole set, not over the variants next to it.
  const parent = component.parentId ? graph.getNode(component.parentId) : undefined
  const { x, width } = getAxisAlignedWorldBounds(
    parent?.type === 'COMPONENT_SET' ? parent : component,
    graph
  )
  return { x: x + width + GAP, y: getAxisAlignedWorldBounds(component, graph).y }
}

/** Brings a point of the page into a layer; one that cannot be drawn leaves it as it is. */
function pointInside({ graph }: EditorContext, layerId: string): (point: Vector) => Vector {
  const layer = graph.getNode(layerId)
  const inverse = layer && Matrix.invert(getWorldMatrix(layer, graph))
  return (point) => (inverse ? Matrix.mapPoint(inverse, point) : point)
}

/** Moves a layer so that its bounds start at a point of the page, however its parent is turned. */
function moveBoundsTo(ctx: EditorContext, layer: SceneNode, inside: Transform, corner: Vector) {
  const bounds = getAxisAlignedWorldBounds(layer, ctx.graph)
  const from = inside({ x: 0, y: 0 })
  const to = inside({ x: corner.x - bounds.x, y: corner.y - bounds.y })
  ctx.graph.updateNode(layer.id, { x: layer.x + to.x - from.x, y: layer.y + to.y - from.y })
}

type Transform = ReturnType<typeof pointInside>

export function createComponentInstanceActions(ctx: EditorContext) {
  function placeInstance(
    componentId: string,
    x: number | undefined,
    y: number | undefined,
    parentId: string
  ): string | null {
    const component = ctx.graph.getNode(componentId)
    if (component?.type !== 'COMPONENT') return null
    if (!canCreateInstance(ctx.graph, componentId, parentId)) return null
    if (!prepareSlotEdits(ctx, [parentId])) return null

    const selection = new Set(ctx.state.selectedIds)
    const corner = placeBeside(ctx, component)
    const inside = pointInside(ctx, parentId)
    const beside = inside(corner)
    const instance = ctx.graph.createInstance(componentId, parentId, {
      x: x ?? beside.x,
      y: y ?? beside.y
    })
    if (!instance) return null
    if (x === undefined && y === undefined) moveBoundsTo(ctx, instance, inside, corner)

    const { id } = instance
    ctx.setSelectedIds(new Set([id]))
    // Redo brings back the instance as it was when undone, with its layers' ids, so later steps
    // that edited those layers find them again.
    let undone = { layers: new Map<string, SceneNode>(), index: -1 }
    ctx.undo.push({
      label: 'Create instance',
      forward: () => {
        const root = undone.layers.get(id)
        if (root) {
          restoreSubtree(ctx.graph, root, parentId, undone.layers)
          ctx.graph.reorderChild(id, parentId, undone.index)
        }
        ctx.setSelectedIds(new Set([id]))
      },
      inverse: () => {
        undone = {
          layers: snapshotSubtree(ctx.graph, id),
          index: ctx.graph.getNode(parentId)?.childIds.indexOf(id) ?? -1
        }
        ctx.graph.deleteNode(id)
        ctx.setSelectedIds(new Set(selection))
      }
    })
    return id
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

  return {
    /** Places an instance of a component; claiming a slot it lands in is part of the undo step. */
    createInstanceFromComponent: (
      componentId: string,
      x?: number,
      y?: number,
      parentId = ctx.state.currentPageId
    ) => ctx.undo.runBatch('Create instance', () => placeInstance(componentId, x, y, parentId)),
    detachInstance
  }
}
