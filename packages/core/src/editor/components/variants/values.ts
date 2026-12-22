import { groupBy, isEqual, xor } from 'es-toolkit'

import type { ComponentPropertyDefinition, SceneNode } from '@kalka/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import type { EditorContext } from '#core/editor/types'

import {
  changeDefinition,
  editableSet,
  editVariantSet,
  refreshVariantOptions,
  setVariantValues
} from './edit'
import {
  findExactVariant,
  getComponentSetVariants,
  getVariantDefinitions,
  getVariantOptions,
  setOfVariant,
  variantValues,
  type VariantMutationResult
} from './model'

interface VariantProperty {
  set: SceneNode
  definition: ComponentPropertyDefinition
  /** The values it offers, declared or used by a variant. */
  options: string[]
}

/** A variant property of a set whose layers can all be edited. */
function editableProperty(
  ctx: EditorContext,
  setId: string,
  propertyId: string
): VariantProperty | null {
  const set = editableSet(ctx, setId)
  const definition = getVariantDefinitions(ctx.graph, setId).find(({ id }) => id === propertyId)
  if (!set || !definition) return null
  return { set, definition, options: getVariantOptions(ctx.graph, setId, propertyId) }
}

/** The order of a property's values; the first is its default. */
export function reorderVariantValues(
  ctx: EditorContext,
  setId: string,
  propertyId: string,
  values: string[]
): boolean {
  const property = editableProperty(ctx, setId, propertyId)
  if (!property) return false
  const { set, options } = property
  if (values.length !== options.length || xor(values, options).length > 0) return false
  if (isEqual(values, options)) return true
  editVariantSet(ctx, setId, 'Reorder variant values', () =>
    changeDefinition(ctx, set, propertyId, () => ({
      variantOptions: [...values],
      defaultValue: values.at(0) ?? ''
    }))
  )
  return true
}

/** Offers a value no variant has yet. */
export function addVariantValue(
  ctx: EditorContext,
  setId: string,
  propertyId: string,
  value: string
): boolean {
  const property = editableProperty(ctx, setId, propertyId)
  const added = value.trim()
  if (!property || !added || property.options.includes(added)) return false
  editVariantSet(ctx, setId, 'Add variant value', () =>
    changeDefinition(ctx, property.set, propertyId, () => ({
      variantOptions: [...property.options, added]
    }))
  )
  return true
}

export function renameVariantValue(
  ctx: EditorContext,
  setId: string,
  propertyId: string,
  previous: string,
  newValue: string
): boolean {
  const property = editableProperty(ctx, setId, propertyId)
  const value = newValue.trim()
  if (!property || !value) return false
  const { set, definition, options } = property
  if (!options.includes(previous) || options.includes(value)) return false
  const renamed = (option: string) => (option === previous ? value : option)
  editVariantSet(ctx, setId, 'Rename variant value', () => {
    changeDefinition(ctx, set, propertyId, ({ defaultValue }) => ({
      variantOptions: options.map(renamed),
      defaultValue: renamed(defaultValue)
    }))
    replaceValue(ctx, setId, definition.name, previous, value)
    refreshVariantOptions(ctx, setId)
  })
  return true
}

/** Gives `value` to the variants whose value for the property is `previous`. */
function replaceValue(
  ctx: EditorContext,
  setId: string,
  name: string,
  previous: string,
  value: string
) {
  for (const { id, componentPropertyValues } of getComponentSetVariants(ctx.graph, setId))
    if (componentPropertyValues[name] === previous)
      setVariantValues(ctx, setId, id, { ...componentPropertyValues, [name]: value })
}

/**
 * Removes a value of a property. The variants that have it take `replacement`, without which, or
 * when that would make two variants alike, the set stays as it is.
 */
export function removeVariantValue(
  ctx: EditorContext,
  setId: string,
  propertyId: string,
  value: string,
  replacement?: string
): VariantMutationResult {
  const property = editableProperty(ctx, setId, propertyId)
  if (!property?.options.includes(value)) return { kind: 'invalid' }
  const { set, definition, options } = property
  const { name } = definition
  const remaining = options.filter((option) => option !== value)
  const variants = getComponentSetVariants(ctx.graph, setId).map((variant) => {
    const values = variantValues(ctx.graph, setId, variant)
    const affected = variant.componentPropertyValues[name] === value
    if (affected && replacement) values[name] = replacement
    return { id: variant.id, affected, combination: JSON.stringify(values) }
  })
  if (variants.some(({ affected }) => affected)) {
    if (!replacement || !remaining.includes(replacement)) return { kind: 'invalid' }
    const alike = Object.values(groupBy(variants, ({ combination }) => combination)).filter(
      (group) => group.length > 1 && group.some(({ affected }) => affected)
    )
    if (alike.length > 0)
      return { kind: 'conflict', componentIds: alike.flat().map(({ id }) => id) }
  }
  editVariantSet(ctx, setId, 'Remove variant value', () => {
    changeDefinition(ctx, set, propertyId, ({ defaultValue }) => ({
      variantOptions: remaining,
      defaultValue: defaultValue === value ? (replacement ?? remaining.at(0) ?? '') : defaultValue
    }))
    if (replacement) replaceValue(ctx, setId, name, value, replacement)
  })
  return { kind: 'changed' }
}

/** Changes what one variant is worth for a property, unless another variant is already so. */
export function setVariantPropertyValue(
  ctx: EditorContext,
  variantId: string,
  propertyId: string,
  newValue: string
): VariantMutationResult {
  assertNodeEditable(ctx.graph, variantId)
  const variant = ctx.graph.getNode(variantId)
  const set = setOfVariant(ctx.graph, variant)
  if (!variant || !set) return { kind: 'invalid' }
  const property = getVariantDefinitions(ctx.graph, set.id).find(({ id }) => id === propertyId)
  const value = newValue.trim()
  if (!property || !value) return { kind: 'invalid' }
  const { name } = property
  const { componentPropertyValues } = variant
  if (componentPropertyValues[name] === value) return { kind: 'unchanged' }
  const requested = { ...variantValues(ctx.graph, set.id, variant), [name]: value }
  const twin = findExactVariant(ctx.graph, set.id, requested)
  if (twin && twin.id !== variantId) return { kind: 'conflict', componentIds: [variantId, twin.id] }
  editVariantSet(ctx, set.id, `Change ${name}`, () => {
    setVariantValues(ctx, set.id, variantId, { ...componentPropertyValues, [name]: value })
    refreshVariantOptions(ctx, set.id, { [name]: componentPropertyValues[name] })
  })
  return { kind: 'changed' }
}
