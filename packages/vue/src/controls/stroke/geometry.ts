import { computed, type ComputedRef } from 'vue'

import { BLACK } from '@kalka/core/constants'
import type { Editor } from '@kalka/core/editor'
import { cloneVectorNetwork } from '@kalka/scene-graph'
import type { SceneNode, Stroke, StrokeCap, StrokeJoin } from '@kalka/scene-graph'

import { MIXED, type MergedNodeSelection } from '#vue/controls/node-props/use'

export const DEFAULT_STROKE: Stroke = {
  type: 'SOLID',
  color: BLACK,
  weight: 1,
  opacity: 1,
  visible: true,
  align: 'CENTER'
}

/** The caps the picker offers for a whole stroke. */
const PICKER_CAPS = new Set<string>([
  'NONE',
  'ROUND',
  'SQUARE',
  'ARROW_LINES',
  'ARROW_EQUILATERAL'
] satisfies StrokeCap[])

export function isStrokeCapValue(value: string): value is StrokeCap {
  return PICKER_CAPS.has(value)
}

/** Whether an end of the path has a cap of its own, such as an arrow with one head. */
function hasOwnEndCap({ strokeCap, vectorNetwork }: SceneNode): boolean {
  const vertices = vectorNetwork?.vertices ?? []
  return vertices.some((vertex) => vertex.strokeCap && vertex.strokeCap !== strokeCap)
}

export function createStrokeGeometryState({ nodes, merged }: MergedNodeSelection) {
  return {
    advancedActive: computed(
      () => nodes.value.length > 0 && nodes.value.every(({ strokes }) => strokes.length > 0)
    ),
    // A path with more than one ending reads as mixed, so any choice in the picker applies.
    cap: computed(() => (nodes.value.some(hasOwnEndCap) ? MIXED : merged('strokeCap'))),
    join: computed(() => merged('strokeJoin')),
    miterLimit: computed(() => merged('strokeMiterLimit'))
  }
}

/** One cap for the whole path. The caps its ends had would silently win over it, so they go. */
function capChanges({ strokes, vectorNetwork }: SceneNode, cap: StrokeCap): Partial<SceneNode> {
  const changes: Partial<SceneNode> = {
    strokeCap: cap,
    strokes: strokes.map((stroke) => ({ ...stroke, cap }))
  }
  if (vectorNetwork?.vertices.some((vertex) => vertex.strokeCap)) {
    changes.vectorNetwork = cloneVectorNetwork(vectorNetwork)
    for (const vertex of changes.vectorNetwork.vertices) delete vertex.strokeCap
  }
  return changes
}

/** Cap, join and miter limit of every selected layer; each edit is one undo step. */
export function createStrokeGeometryActions(editor: Editor, nodes: ComputedRef<SceneNode[]>) {
  const limitsBefore = new Map<string, number>()

  function change(label: string, changes: (node: SceneNode) => Partial<SceneNode>) {
    editor.undo.runBatch(label, () => {
      for (const node of nodes.value) editor.updateNodeWithUndo(node.id, changes(node), label)
    })
  }

  function updateMiterLimit(value: number) {
    for (const { id, strokeMiterLimit } of nodes.value) {
      if (!limitsBefore.has(id)) limitsBefore.set(id, strokeMiterLimit)
      editor.updateNode(id, { strokeMiterLimit: Math.max(1, value) })
    }
  }

  return {
    setCap: (cap: StrokeCap) => change('Change stroke cap', (node) => capChanges(node, cap)),
    setJoin: (join: StrokeJoin) =>
      change('Change stroke join', ({ strokes }) => ({
        strokeJoin: join,
        strokes: strokes.map((stroke) => ({ ...stroke, join }))
      })),
    updateMiterLimit,
    commitMiterLimit(value: number) {
      if (limitsBefore.size === 0) updateMiterLimit(value)
      const label = 'Change stroke miter limit'
      editor.undo.runBatch(label, () => {
        for (const { id } of nodes.value) {
          const strokeMiterLimit = limitsBefore.get(id)
          if (strokeMiterLimit !== undefined)
            editor.commitNodeUpdate(id, { strokeMiterLimit }, label)
        }
      })
      limitsBefore.clear()
    }
  }
}
