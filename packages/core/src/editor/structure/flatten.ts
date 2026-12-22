import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { canMakeBooleanSourceNode, hasVisibleStrokeSourceNode } from '#core/canvas/boolean'
import { flattenNodesToVectorProps, outlineStrokeNodesToVectorProps } from '#core/canvas/flatten'
import { prepareSlotEdits } from '#core/editor/components/slots'
import { restoreSubtree, snapshotSubtree } from '#core/editor/history/subtree'
import type { EditorContext } from '#core/editor/types'

import { placesOf } from './places'
import { replaceableSiblings } from './selection'

/** A command that draws layers as one vector: its name, which layers it takes, and the drawing. */
interface VectorCommand {
  label: string
  takes: (layer: SceneNode, graph: SceneGraph) => boolean
  draw: typeof flattenNodesToVectorProps
}

const FLATTEN: VectorCommand = {
  label: 'Flatten',
  takes: canMakeBooleanSourceNode,
  draw: flattenNodesToVectorProps
}

const OUTLINE_TEXT: VectorCommand = { ...FLATTEN, label: 'Outline text' }

const OUTLINE_STROKE: VectorCommand = {
  label: 'Outline stroke',
  takes: (layer, graph) =>
    canMakeBooleanSourceNode(layer, graph) && hasVisibleStrokeSourceNode(layer, graph),
  draw: outlineStrokeNodesToVectorProps
}

/** Replaces sibling layers with one vector, in the place of the lowest; null if that cannot be. */
function replaceWithVector(
  ctx: EditorContext,
  selection: SceneNode[],
  { label, takes, draw }: VectorCommand
): string | null {
  const renderer = ctx.getRenderer()
  if (!renderer) return null
  const found = replaceableSiblings(ctx, selection)
  if (!found?.siblings.every((layer) => takes(layer, ctx.graph))) return null
  const { parent, siblings } = found
  const drawing = draw(renderer, ctx.graph, siblings)
  if (!drawing) return null

  const parentId = parent.id
  return ctx.undo.runBatch(label, () => {
    prepareSlotEdits(ctx, [parentId])
    const before = new Set(ctx.state.selectedIds)
    const originals = placesOf(ctx.graph, siblings).map(({ id, index }) => ({
      id,
      index,
      layers: snapshotSubtree(ctx.graph, id)
    }))
    const lowest = originals[0].index

    const replace = (look: Partial<SceneNode>) => {
      const vector = ctx.graph.createNode('VECTOR', parentId, look)
      ctx.graph.insertChildAt(vector.id, parentId, lowest)
      for (const { id } of originals) ctx.graph.deleteNode(id)
      ctx.setSelectedIds(new Set([vector.id]))
      return vector
    }
    const vector = structuredClone(replace({ ...drawing, name: label, strokes: [] }))

    ctx.undo.push({
      label,
      forward: () => replace(vector),
      inverse: () => {
        ctx.graph.deleteNode(vector.id)
        for (const { id, index, layers } of originals) {
          if (restoreSubtree(ctx.graph, layers, id, parentId))
            ctx.graph.insertChildAt(id, parentId, index)
        }
        ctx.setSelectedIds(new Set(before))
      }
    })
    return vector.id
  })
}

export const flattenSelected = (ctx: EditorContext, layers: SceneNode[]) =>
  replaceWithVector(ctx, layers, FLATTEN)

export const outlineStrokeSelected = (ctx: EditorContext, layers: SceneNode[]) =>
  replaceWithVector(ctx, layers, OUTLINE_STROKE)

/** Only a selection of nothing but text can be outlined. */
export const outlineTextSelected = (ctx: EditorContext, layers: SceneNode[]) =>
  layers.every((layer) => layer.type === 'TEXT')
    ? replaceWithVector(ctx, layers, OUTLINE_TEXT)
    : null
