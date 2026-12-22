import { pick } from 'es-toolkit/object'

import type { SceneNode } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

/** Values to write on layers, by the layer's id. */
export type LayerFields = [id: string, fields: Partial<SceneNode>][]

type Graph = EditorContext['graph']

/** A copy of what these layers have for these fields; layers that are gone are left out. */
export function readLayerFields(
  graph: Graph,
  ids: Iterable<string>,
  fields: readonly (keyof SceneNode)[]
): LayerFields {
  return [...ids].flatMap((id): LayerFields => {
    const layer = graph.getNode(id)
    return layer ? [[id, structuredClone(pick(layer, fields))]] : []
  })
}

/** What to write on layers for them to be again as they are before `changes`. */
export function readBeforeChanges(graph: Graph, changes: LayerFields): LayerFields {
  return changes.flatMap(([id, fields]) =>
    readLayerFields(graph, [id], Object.keys(fields) as (keyof SceneNode)[])
  )
}

/** Writes copies, so that a later edit of a layer cannot change what an undo step holds. */
export function writeLayerFields(graph: Graph, layers: LayerFields): void {
  for (const [id, fields] of layers) graph.updateNode(id, structuredClone(fields))
}

/** Runs a change to some fields of some layers, and records it as one undo step. */
export function recordLayerFields(
  ctx: EditorContext,
  label: string,
  ids: readonly string[],
  fields: readonly (keyof SceneNode)[],
  change: () => void
): void {
  const before = readLayerFields(ctx.graph, ids, fields)
  change()
  const after = readLayerFields(ctx.graph, ids, fields)
  const write = (layers: LayerFields) => () => {
    writeLayerFields(ctx.graph, layers)
    ctx.requestRender()
  }
  ctx.undo.push({ label, forward: write(after), inverse: write(before) })
  ctx.requestRender()
}

/** Changes fields of one layer as one undo step, and lays it out again when that may resize it. */
export function editLayer(
  ctx: EditorContext,
  label: string,
  id: string,
  changes: Partial<SceneNode>
): void {
  if (!ctx.graph.getNode(id)) return
  const write = (layers: LayerFields) => () => {
    writeLayerFields(ctx.graph, layers)
    if ('text' in changes || 'visible' in changes) ctx.runLayoutForNode(id)
    ctx.requestRender()
  }
  const after: LayerFields = [[id, changes]]
  ctx.undo.execute({
    label,
    forward: write(after),
    inverse: write(readBeforeChanges(ctx.graph, after))
  })
}
