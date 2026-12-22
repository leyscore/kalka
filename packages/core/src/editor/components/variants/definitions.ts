import { isEqual, omit, xor } from 'es-toolkit'

import { createComponentPropertyId } from '@kalka/scene-graph'
import type {
  ComponentPropertyDefinition,
  ComponentPropertyType,
  SceneNode
} from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

import {
  changeDefinition,
  editableSet,
  editVariantSet,
  refreshVariantOptions,
  setVariantValues,
  variantName
} from './edit'
import { getComponentSetVariants } from './model'

/** Whether two lists hold the same ids, once each, in any order. */
const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && xor(a, b).length === 0

const isNameTaken = ({ componentPropertyDefinitions }: SceneNode, name: string, except?: string) =>
  componentPropertyDefinitions.some((other) => other.id !== except && other.name === name)

/** Gives every variant of a set the values `change` makes of its own. */
function changeVariantValues(
  ctx: EditorContext,
  setId: string,
  change: (values: Record<string, string>) => Record<string, string>
) {
  for (const { id, componentPropertyValues } of getComponentSetVariants(ctx.graph, setId))
    setVariantValues(ctx, setId, id, change(componentPropertyValues))
}

/** The order of a set's properties, which its variants' names follow. */
export function reorderPropertyDefinitions(
  ctx: EditorContext,
  setId: string,
  propertyIds: string[]
): boolean {
  const set = editableSet(ctx, setId)
  const definitions = set?.componentPropertyDefinitions ?? []
  const current = definitions.map(({ id }) => id)
  if (!set || !sameIds(propertyIds, current)) return false
  if (isEqual(propertyIds, current)) return true
  editVariantSet(ctx, setId, 'Reorder properties', () => {
    ctx.graph.updateNode(setId, {
      componentPropertyDefinitions: definitions.toSorted(
        (a, b) => propertyIds.indexOf(a.id) - propertyIds.indexOf(b.id)
      )
    })
    for (const { id, componentPropertyValues } of getComponentSetVariants(ctx.graph, setId)) {
      const name = variantName(ctx, setId, componentPropertyValues)
      if (name !== undefined) ctx.graph.updateNode(id, { name })
    }
  })
  return true
}

/** Adds a property to a set; a variant property gives every variant its default value. */
export function addPropertyDefinition(
  ctx: EditorContext,
  setId: string,
  name: string,
  type: ComponentPropertyType = 'VARIANT',
  defaultValue = ''
): string | undefined {
  const set = editableSet(ctx, setId)
  const label = name.trim()
  if (!set || !label || isNameTaken(set, label)) return undefined
  const definition: ComponentPropertyDefinition = {
    id: createComponentPropertyId(),
    name: label,
    type,
    defaultValue,
    variantOptions: type === 'VARIANT' ? [defaultValue] : undefined
  }
  editVariantSet(ctx, setId, 'Add property', () => {
    ctx.graph.updateNode(setId, {
      componentPropertyDefinitions: [...set.componentPropertyDefinitions, definition]
    })
    if (type !== 'VARIANT') return
    changeVariantValues(ctx, setId, (values) => ({ ...values, [label]: defaultValue }))
    refreshVariantOptions(ctx, setId)
  })
  return definition.id
}

export function removePropertyDefinition(
  ctx: EditorContext,
  setId: string,
  propertyId: string
): boolean {
  const set = editableSet(ctx, setId)
  const removed = set?.componentPropertyDefinitions.find(({ id }) => id === propertyId)
  if (!set || !removed) return false
  editVariantSet(ctx, setId, 'Remove property', () => {
    ctx.graph.updateNode(setId, {
      componentPropertyDefinitions: set.componentPropertyDefinitions.filter(
        (definition) => definition !== removed
      )
    })
    if (removed.type !== 'VARIANT') return
    changeVariantValues(ctx, setId, (values) => omit(values, [removed.name]))
    refreshVariantOptions(ctx, setId)
  })
  return true
}

export function renamePropertyDefinition(
  ctx: EditorContext,
  setId: string,
  propertyId: string,
  newName: string
): boolean {
  const set = editableSet(ctx, setId)
  const renamed = set?.componentPropertyDefinitions.find(({ id }) => id === propertyId)
  const name = newName.trim()
  if (!set || !renamed || !name || isNameTaken(set, name, propertyId)) return false
  const { name: previous, type } = renamed
  if (previous === name) return true
  editVariantSet(ctx, setId, 'Rename property', () => {
    changeDefinition(ctx, set, propertyId, () => ({ name }))
    if (type !== 'VARIANT') return
    changeVariantValues(ctx, setId, (values) => ({
      ...omit(values, [previous]),
      [name]: values[previous] ?? ''
    }))
  })
  return true
}
