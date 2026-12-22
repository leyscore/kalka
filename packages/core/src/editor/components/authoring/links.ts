import { isEqual } from 'es-toolkit'

import { instanceExposureIssue } from '@kalka/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { editLayer } from '#core/editor/components/layer-fields'
import type { EditorContext } from '#core/editor/types'

import { componentAuthoringContext, ownLayers } from './context'
import { createComponentProperty } from './definitions'
import { canShowValue, LAYER_FIELDS, type ExposableComponentField } from './fields'
import { showValue } from './show'

/** The layer's place in its component, if a property can drive this field of it. */
function editableField(ctx: EditorContext, nodeId: string, field: ExposableComponentField) {
  const context = componentAuthoringContext(ctx.graph, nodeId)
  if (!context?.fields.includes(field)) return null
  assertNodeEditable(ctx.graph, nodeId)
  assertNodeEditable(ctx.graph, context.owner.id)
  return context
}

/** Links a field of a layer to a property, which it shows from then on; null takes the link off. */
export function bindComponentProperty(
  ctx: EditorContext,
  nodeId: string,
  field: ExposableComponentField,
  propertyId: string | null
): boolean {
  const context = editableField(ctx, nodeId, field)
  if (!context) return false
  const { node, owners } = context
  const links = node.componentPropertyReferences.filter((link) => link.field !== field)
  if (!propertyId) {
    if (links.length < node.componentPropertyReferences.length)
      editLayer(ctx, 'Detach component property', nodeId, { componentPropertyReferences: links })
    return true
  }
  const property = owners
    .flatMap((owner) => owner.componentPropertyDefinitions)
    .find(({ id }) => id === propertyId)
  if (property?.type !== LAYER_FIELDS[field].type) return false
  if (!canShowValue(ctx.graph, node, field, property.defaultValue)) return false
  const linked = [...links, { propertyId, field }]
  if (isEqual(linked, node.componentPropertyReferences)) return true
  const label = 'Link component property'
  ctx.undo.runBatch(label, () => {
    editLayer(ctx, label, nodeId, { componentPropertyReferences: linked })
    // A linked layer shows the property's default, as every instance without a value does.
    showValue(ctx, node, field, property.defaultValue)
  })
  return true
}

/** Creates a property from a layer field, defaulting to what the layer shows, and links it. */
export function exposeComponentProperty(
  ctx: EditorContext,
  nodeId: string,
  field: ExposableComponentField,
  name: string
): string | null {
  const context = editableField(ctx, nodeId, field)
  if (!context) return null
  const { type, read } = LAYER_FIELDS[field]
  return ctx.undo.runBatch('Create component property', () => {
    const id = createComponentProperty(ctx, context.owner.id, name, type, read(context.node))
    if (id) bindComponentProperty(ctx, nodeId, field, id)
    return id
  })
}

/** The layers a property is linked to, and by which field. */
export const getComponentPropertyBindings = (
  { graph }: EditorContext,
  ownerId: string,
  propertyId: string
) =>
  ownLayers(graph, ownerId).flatMap(({ id: nodeId, name, componentPropertyReferences }) =>
    componentPropertyReferences
      .filter((link) => link.propertyId === propertyId)
      .map(({ field }) => ({ nodeId, name, field }))
  )

/** Shows a nested instance's properties on instances of its component, as Figma does. */
export function setInstanceExposed(ctx: EditorContext, nodeId: string, exposed: boolean): boolean {
  const node = ctx.graph.getNode(nodeId)
  if (node?.type !== 'INSTANCE') return false
  const issue = instanceExposureIssue(ctx.graph, node)
  // An instance left with nothing to expose can still be hidden.
  if (issue && (exposed || issue !== 'nothing-to-expose')) return false
  assertNodeEditable(ctx.graph, nodeId)
  if (node.isExposedInstance !== exposed)
    editLayer(ctx, exposed ? 'Expose nested instance' : 'Hide nested instance', nodeId, {
      isExposedInstance: exposed
    })
  return true
}
