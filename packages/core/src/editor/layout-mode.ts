import { pick } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import type { LayoutMode, SceneGraph, SceneNode } from '@kalka/scene-graph'

import { computeLayout } from '#core/layout'

import { readLayers } from './history/layer-states'
import { overrideEdit } from './history/override-edit'
import { flowOrder, inferredFlow } from './layout-inference'
import { boxesOf, flowLayers, layoutModeChanges } from './layout-mode/changes'
import type { EditorContext } from './types'

/** Where layers sit, and their sizes. */
const placesOf = (graph: SceneGraph, ids: Iterable<string>) =>
  readLayers(graph, ids, ({ x, y, width, height }) => ({ x, y, width, height }))

export function createLayoutModeActions(ctx: EditorContext) {
  function setLayoutMode(id: string, mode: LayoutMode) {
    const { graph } = ctx
    const frame = graph.getNode(id)
    if (!frame) return
    const changes = layoutModeChanges(graph, frame, mode)
    const fields = Object.keys(changes) as (keyof SceneNode)[]
    /** The fields the change writes, and the size that laying the frame out may give it. */
    const read = (layer: SceneNode) => structuredClone(pick(layer, [...fields, 'width', 'height']))
    const before = read(frame)
    // Turning the layout off again leaves layers where it put them, so undo needs their old places.
    const inside = frame.layoutMode === 'NONE' ? graph.flattenTree(id) : []
    const places = placesOf(
      graph,
      inside.map(({ node }) => node.id)
    )
    const override = overrideEdit(graph, id, fields)

    const apply = (values: Partial<SceneNode>) => {
      ctx.graph.updateNode(id, values)
      override.mark()
      if (mode !== 'NONE') computeLayout(ctx.graph, id)
      ctx.runLayoutForNode(id)
    }
    apply(changes)
    const after = read(graph.getNode(id) ?? frame)
    const settled = placesOf(graph, places.keys())
    const moved = [...places].filter(([layerId, place]) => !isEqual(place, settled.get(layerId)))

    ctx.undo.push({
      label: mode === 'NONE' ? 'Remove auto layout' : 'Add auto layout',
      forward: () => apply(after),
      inverse: () => {
        ctx.graph.updateNode(id, before)
        override.forget()
        for (const [layerId, place] of moved) ctx.graph.updateNode(layerId, place)
        ctx.runLayoutForNode(id)
      }
    })
  }

  /** Puts a frame's layers in the order they read along the flow; absolute ones keep their places. */
  function orderAlongFlow(frame: SceneNode, readingOrder: readonly string[]) {
    const current = [...frame.childIds]
    const inFlow = new Set(readingOrder)
    const next = readingOrder.values()
    const ordered = current.map((id) => (inFlow.has(id) ? (next.next().value ?? id) : id))
    if (isEqual(ordered, current)) return
    const arrange = (ids: readonly string[]) => () => {
      for (const [index, id] of ids.entries()) ctx.graph.insertChildAt(id, frame.id, index)
    }
    ctx.undo.execute({
      label: 'Add auto layout',
      forward: arrange(ordered),
      inverse: arrange(current)
    })
  }

  /**
   * Gives a frame auto layout as Shift+A does in Figma: a row or a column, whichever its layers
   * are spread along, in the order they read, so the frame looks the same.
   */
  function addAutoLayout(id: string) {
    const frame = ctx.graph.getNode(id)
    if (frame?.layoutMode !== 'NONE') return
    const layers = flowLayers(ctx.graph, id)
    const boxes = boxesOf(ctx.graph, id, layers)
    const flow = inferredFlow(boxes)
    ctx.undo.runBatch('Add auto layout', () => {
      const order = flowOrder(boxes, flow)
      orderAlongFlow(
        frame,
        order.map((index) => layers[index].id)
      )
      setLayoutMode(id, flow)
    })
  }

  return { setLayoutMode, addAutoLayout }
}
