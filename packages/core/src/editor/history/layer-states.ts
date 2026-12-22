import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { EditorContext } from '#core/editor/types'

/** Some fields of some layers, by layer id. */
export type LayerStates = ReadonlyMap<string, Partial<SceneNode>>

/** Reads the layers that exist. */
export function readLayers<T>(
  graph: SceneGraph,
  ids: Iterable<string>,
  read: (layer: SceneNode) => T
): Map<string, T> {
  const states = new Map<string, T>()
  for (const id of ids) {
    const layer = graph.getNode(id)
    if (layer) states.set(id, read(layer))
  }
  return states
}

export const positionsOf = (graph: SceneGraph, ids: Iterable<string>) =>
  readLayers(graph, ids, ({ x, y }): Vector => ({ x, y }))

/** Records a change that has been made to layers: undo and redo write one state or the other. */
export function recordStates(
  ctx: EditorContext,
  label: string,
  before: LayerStates,
  after: LayerStates
) {
  const write = (states: LayerStates) => () => {
    for (const [id, fields] of states) {
      ctx.graph.updateNode(id, fields)
      ctx.runLayoutForNode(id)
    }
  }
  ctx.undo.push({ label, forward: write(after), inverse: write(before) })
}
