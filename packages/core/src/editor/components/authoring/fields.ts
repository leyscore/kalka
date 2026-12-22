import { canCreateInstance, resolveComponentPropertyValue } from '@kalka/scene-graph'
import type {
  ComponentPropertyDefinition,
  ComponentPropertyReferenceField,
  SceneGraph,
  SceneNode
} from '@kalka/scene-graph'

import { editLayer } from '#core/editor/components/layer-fields'
import { textAutoResizeChanges } from '#core/editor/text/auto-resize'
import { pathTextEditChanges } from '#core/editor/text/path-edit'
import type { EditorContext } from '#core/editor/types'

export type ExposableComponentField = Exclude<ComponentPropertyReferenceField, 'SLOT_CONTENT'>

interface LayerField {
  /** The type of property that can drive the field. */
  type: ComponentPropertyDefinition['type']
  isOn: (layer: SceneNode) => boolean
  /** What the layer has for it, as a property's value. */
  read: (layer: SceneNode) => string
}

/** What a property can drive on a layer, in the order the panel offers it. */
export const LAYER_FIELDS: Record<ExposableComponentField, LayerField> = {
  VISIBLE: { type: 'BOOLEAN', isOn: () => true, read: ({ visible }) => String(visible) },
  TEXT: { type: 'TEXT', isOn: ({ type }) => type === 'TEXT', read: ({ text }) => text },
  INSTANCE_SWAP: {
    type: 'INSTANCE_SWAP',
    isOn: ({ type }) => type === 'INSTANCE',
    read: ({ componentId }) => componentId ?? ''
  }
}

const FIELD_NAMES = Object.keys(LAYER_FIELDS) as ExposableComponentField[]

export const offeredFields = (layer: SceneNode): ExposableComponentField[] =>
  FIELD_NAMES.filter((field) => LAYER_FIELDS[field].isOn(layer))

/** The types a layer field can drive; variants and slots have their own authoring. */
export const isAuthoredType = (type: ComponentPropertyDefinition['type']): boolean =>
  FIELD_NAMES.some((field) => LAYER_FIELDS[field].type === type)

/** Whether a property of this type can be worth `value`. */
export function isPropertyValue(
  graph: SceneGraph,
  type: ComponentPropertyDefinition['type'],
  value: string
): boolean {
  if (type === 'BOOLEAN') return value === 'true' || value === 'false'
  return type !== 'INSTANCE_SWAP' || resolveComponentPropertyValue(graph, value) !== null
}

/** Whether the layer can show `value`; a swap must not put a component inside itself. */
export function canShowValue(
  graph: SceneGraph,
  layer: SceneNode,
  field: ExposableComponentField,
  value: string
): boolean {
  const { type, isOn } = LAYER_FIELDS[field]
  if (!isOn(layer) || !isPropertyValue(graph, type, value)) return false
  if (field !== 'INSTANCE_SWAP') return true
  const target = resolveComponentPropertyValue(graph, value)
  return !!target && !!layer.parentId && canCreateInstance(graph, target.id, layer.parentId)
}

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
