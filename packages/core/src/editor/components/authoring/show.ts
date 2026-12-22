import { resolveComponentPropertyValue } from '@kalka/scene-graph'
import type { SceneNode } from '@kalka/scene-graph'

import { editLayer } from '#core/editor/components/layer-fields'
import { textAutoResizeChanges } from '#core/editor/text/auto-resize'
import { pathTextEditChanges } from '#core/editor/text/path-edit'
import type { EditorContext } from '#core/editor/types'

import type { ExposableComponentField } from './fields'

/** What showing `text` changes on a text layer, its size included. */
export function shownTextChanges(layer: SceneNode, text: string): Partial<SceneNode> {
  const edit = { text }
  return { ...edit, ...textAutoResizeChanges(layer, edit), ...pathTextEditChanges(layer, edit) }
}

/** Makes a layer of a main component show a property's default. */
export function showValue(
  ctx: EditorContext,
  layer: SceneNode,
  field: ExposableComponentField,
  value: string
): void {
  const label = 'Change property source'
  if (field === 'TEXT') return editLayer(ctx, label, layer.id, shownTextChanges(layer, value))
  if (field === 'VISIBLE') return editLayer(ctx, label, layer.id, { visible: value === 'true' })
  const target = resolveComponentPropertyValue(ctx.graph, value)?.id
  const previous = layer.componentId
  if (!target || !previous || previous === target) return
  const swapTo = (componentId: string) => () => {
    ctx.graph.swapInstanceComponent(layer.id, componentId)
    ctx.runLayoutForNode(layer.id)
    ctx.requestRender()
  }
  ctx.undo.execute({ label, forward: swapTo(target), inverse: swapTo(previous) })
}
