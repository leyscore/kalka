import type { Editor, NodePreview } from '@kalka/core/editor'
import {
  isNumericVariableBindingField,
  parseEffectBindingField,
  resolvedEffectBindings,
  type SceneNode
} from '@kalka/scene-graph'

import type { BindingTarget } from '#vue/controls/binding-provider/types'

const PAINT_COLOR = /^(?<paints>fills|strokes)\/(?<index>\d+)\/color$/

/** What binding a field to a variable of this value changes in a layer. */
function boundChanges(
  editor: Editor,
  node: SceneNode,
  path: string,
  variableId: string,
  value: unknown
): Partial<SceneNode> {
  const boundVariables = { ...node.boundVariables, [path]: variableId }
  if (typeof value === 'number' && isNumericVariableBindingField(path))
    return { boundVariables, [path]: value }

  const { paints, index } = PAINT_COLOR.exec(path)?.groups ?? {}
  if (paints && typeof value === 'object' && value !== null && 'r' in value) {
    const layerPaints = paints === 'fills' ? node.fills : node.strokes
    const color = structuredClone(value)
    return {
      boundVariables,
      [paints]: layerPaints.map((paint, i) => (i === Number(index) ? { ...paint, color } : paint))
    }
  }

  const { effects } = parseEffectBindingField(path)
    ? resolvedEffectBindings(editor.graph, { ...node, boundVariables })
    : {}
  return effects ? { boundVariables, effects } : { boundVariables }
}

/** Shows layers as if bound to the variable under the pointer, without changing the document. */
export function createBindingPreview(
  editor: Editor,
  resolve: (variableId: string, target: BindingTarget) => unknown
) {
  let shown: NodePreview | undefined

  return (targets: BindingTarget[], variableId: string | null): void => {
    if (variableId === null) {
      shown?.cancel()
      shown = undefined
      return
    }
    // Worked out before the first of them shows, since a layer may be the target twice.
    const updates = targets.flatMap((target) => {
      const node = editor.getNode(target.nodeId)
      const value = resolve(variableId, target)
      if (!node || value === undefined) return []
      const { id } = node
      return { id, changes: boundChanges(editor, node, target.path, variableId, value) }
    })
    if (updates.length === 0) return
    // The canvas ends a preview by itself, for one when the document changes.
    if (!shown || shown.closed) shown = editor.beginNodePreview('Preview variable')
    for (const { id, changes } of updates) shown.update(id, changes)
  }
}
