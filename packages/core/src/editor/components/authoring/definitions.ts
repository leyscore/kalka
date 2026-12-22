import { isEqual, uniq } from 'es-toolkit'

import { createComponentPropertyId, removeComponentProperty } from '@kalka/scene-graph'
import type { ComponentPropertyDefinition, SceneNode } from '@kalka/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { editLayer, recordLayerFields } from '#core/editor/components/layer-fields'
import { reorderPropertyDefinitions } from '#core/editor/components/variants/definitions'
import type { EditorContext } from '#core/editor/types'

import { componentPropertySources, definesProperties, isPropertyNameTaken } from './context'
import { canShowValue, isAuthoredType, isPropertyValue } from './fields'
import { showValue } from './show'

/** The component or set, once it is known to be editable: this throws if it is not. */
function editableOwner(ctx: EditorContext, ownerId: string): SceneNode | undefined {
  const owner = ctx.graph.getNode(ownerId)
  if (!definesProperties(owner)) return undefined
  assertNodeEditable(ctx.graph, ownerId)
  return owner
}

function editableProperty(ctx: EditorContext, ownerId: string, propertyId: string) {
  const owner = editableOwner(ctx, ownerId)
  const definition = owner?.componentPropertyDefinitions.find(({ id }) => id === propertyId)
  return owner && definition && isAuthoredType(definition.type) ? { owner, definition } : null
}

function editDefinitions(
  ctx: EditorContext,
  label: string,
  owner: SceneNode,
  edit: (definitions: ComponentPropertyDefinition[]) => ComponentPropertyDefinition[]
) {
  const componentPropertyDefinitions = edit(owner.componentPropertyDefinitions)
  editLayer(ctx, label, owner.id, { componentPropertyDefinitions })
}

/** Replaces one property of a list, leaving the others as they are. */
const replacing =
  (propertyId: string, changes: Partial<ComponentPropertyDefinition>) =>
  (definitions: ComponentPropertyDefinition[]) =>
    definitions.map((definition) =>
      definition.id === propertyId ? { ...definition, ...changes } : definition
    )

export function createComponentProperty(
  ctx: EditorContext,
  ownerId: string,
  name: string,
  type: ComponentPropertyDefinition['type'],
  defaultValue: string
): string | null {
  const owner = editableOwner(ctx, ownerId)
  const label = name.trim()
  if (!owner || !label || isPropertyNameTaken(ctx.graph, owner, label)) return null
  if (!isAuthoredType(type) || !isPropertyValue(ctx.graph, type, defaultValue)) return null
  const id = createComponentPropertyId()
  editDefinitions(ctx, 'Create component property', owner, (definitions) => [
    ...definitions,
    { id, name: label, type, defaultValue }
  ])
  return id
}

export function renameComponentProperty(
  ctx: EditorContext,
  ownerId: string,
  propertyId: string,
  newName: string
): boolean {
  const property = editableProperty(ctx, ownerId, propertyId)
  const name = newName.trim()
  if (!property || !name || isPropertyNameTaken(ctx.graph, property.owner, name, propertyId))
    return false
  if (property.definition.name !== name)
    editDefinitions(
      ctx,
      'Rename component property',
      property.owner,
      replacing(propertyId, { name })
    )
  return true
}

/** The property's one default, shown by every linked layer and every instance without a value. */
export function setComponentPropertyDefault(
  ctx: EditorContext,
  ownerId: string,
  propertyId: string,
  defaultValue: string
): boolean {
  const { graph } = ctx
  const property = editableProperty(ctx, ownerId, propertyId)
  if (!property || !isPropertyValue(graph, property.definition.type, defaultValue)) return false
  const shownBy = componentPropertySources(graph, ownerId, propertyId)
  if (!shownBy.every(({ node, field }) => canShowValue(graph, node, field, defaultValue)))
    return false
  for (const { node } of shownBy) assertNodeEditable(graph, node.id)
  if (property.definition.defaultValue === defaultValue) return true
  const label = 'Change component property default'
  ctx.undo.runBatch(label, () => {
    editDefinitions(ctx, label, property.owner, replacing(propertyId, { defaultValue }))
    for (const { node, field } of shownBy) showValue(ctx, node, field, defaultValue)
  })
  return true
}

/** Removes a property, the links of the layers it drives and the values instances give it. */
export function deleteComponentProperty(
  ctx: EditorContext,
  ownerId: string,
  propertyId: string
): boolean {
  if (!editableProperty(ctx, ownerId, propertyId)) return false
  const concerned = ctx.graph
    .nodesSetting('componentPropertyReferences', 'componentPropertyAssignments')
    .filter(
      ({ componentPropertyReferences: links, componentPropertyAssignments: values }) =>
        links.some((link) => link.propertyId === propertyId) || Object.hasOwn(values, propertyId)
    )
    .map(({ id }) => id)
  recordLayerFields(
    ctx,
    'Delete component property',
    uniq([ownerId, ...concerned]),
    ['componentPropertyDefinitions', 'componentPropertyReferences', 'componentPropertyAssignments'],
    () => removeComponentProperty(ctx.graph, ownerId, propertyId)
  )
  return true
}

/**
 * Moves a property to `index` among the others; slots keep their place. `.fig` keeps the order,
 * and a set's variant names follow its variant properties' order.
 */
export function moveComponentProperty(
  ctx: EditorContext,
  ownerId: string,
  propertyId: string,
  index: number
): boolean {
  const owner = editableOwner(ctx, ownerId)
  const definitions = owner?.componentPropertyDefinitions ?? []
  const movable = definitions.filter(({ type }) => type !== 'SLOT')
  const moved = movable.find(({ id }) => id === propertyId)
  if (!owner || !moved || !(index in movable)) return false
  const order = movable.filter((definition) => definition !== moved).toSpliced(index, 0, moved)
  const reordered = definitions.map((definition) =>
    definition.type === 'SLOT' ? definition : (order.shift() ?? definition)
  )
  if (isEqual(reordered, definitions)) return true
  if (owner.type === 'COMPONENT_SET')
    return reorderPropertyDefinitions(
      ctx,
      ownerId,
      reordered.map(({ id }) => id)
    )
  editDefinitions(ctx, 'Reorder component properties', owner, () => reordered)
  return true
}
