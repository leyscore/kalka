import { compact, groupBy, uniq } from 'es-toolkit'

import {
  compareCanvasPosition,
  defaultVariant,
  type ComponentPropertyDefinition,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

/** What a variant is worth for each variant property, by the property's name. */
export type VariantValues = Record<string, string>

/** Some variants of a set. */
export interface SomeVariants {
  componentIds: string[]
}

/** Variants that share all their values, so an instance cannot tell them apart. */
export interface VariantConflict extends SomeVariants {
  values: VariantValues
}

/** Variants without a value for a property. */
interface MissingValue extends SomeVariants {
  propertyId: string
  propertyName: string
}

/** One of several things something can be, by `kind`, with what there is to say of each. */
type OneOf<Kinds extends object> = {
  [Kind in keyof Kinds]: { kind: Kind } & Kinds[Kind]
}[keyof Kinds]

export type VariantValidationIssue = OneOf<{
  'duplicate-combination': VariantConflict
  'missing-value': MissingValue
}>

/** What came of asking an instance to show another variant. */
export type VariantTransitionResult = OneOf<
  Record<'changed' | 'unchanged', { componentId: string }> & {
    unavailable: { requested: VariantValues }
    invalid: object
  }
>

/** What came of a change to the values of variants; two that would be alike stop it. */
export type VariantMutationResult = OneOf<
  Record<'changed' | 'unchanged' | 'invalid', object> & { conflict: SomeVariants }
>

export type VariantOptionAvailability = {
  value: string
  available: boolean
}

export function getComponentSet(graph: SceneGraph, setId: string): SceneNode | undefined {
  const set = graph.getNode(setId)
  if (set?.type === 'COMPONENT_SET') return set
  return undefined
}

/** The set a component is a variant of. */
export function setOfVariant(
  graph: SceneGraph,
  component: SceneNode | undefined
): SceneNode | undefined {
  if (component?.type !== 'COMPONENT' || !component.parentId) return undefined
  return getComponentSet(graph, component.parentId)
}

export const getVariantDefinitions = (
  graph: SceneGraph,
  setId: string
): ComponentPropertyDefinition[] =>
  getComponentSet(graph, setId)?.componentPropertyDefinitions.filter(
    ({ type }) => type === 'VARIANT'
  ) ?? []

export const getComponentSetVariants = (graph: SceneGraph, setId: string): SceneNode[] =>
  getComponentSet(graph, setId)
    ? graph.getChildren(setId).filter(({ type }) => type === 'COMPONENT')
    : []

/** The variant's value for every variant property of its set, empty where it has none. */
export function variantValues(
  graph: SceneGraph,
  setId: string,
  { componentPropertyValues }: Pick<SceneNode, 'componentPropertyValues'>
): VariantValues {
  const names = getVariantDefinitions(graph, setId).map(({ name }) => name)
  return Object.fromEntries(names.map((name) => [name, componentPropertyValues[name] ?? '']))
}

/** The values the variants of a set use, by property name. */
export function collectVariantOptions(graph: SceneGraph, setId: string): Map<string, Set<string>> {
  const variants = getComponentSetVariants(graph, setId)
  return new Map(
    getVariantDefinitions(graph, setId).map(({ name }) => [
      name,
      new Set(compact(variants.map((variant) => variant.componentPropertyValues[name])))
    ])
  )
}

/** Declared values stay available even before a component uses them. */
export function getVariantOptions(graph: SceneGraph, setId: string, propertyId: string): string[] {
  const property = getVariantDefinitions(graph, setId).find(({ id }) => id === propertyId)
  if (!property) return []
  const used = collectVariantOptions(graph, setId).get(property.name) ?? []
  return uniq([...(property.variantOptions ?? []), ...used])
}

/** The variant with these values, the first on the canvas when several have them. */
export function findVariantByValues(
  graph: SceneGraph,
  setId: string,
  values: VariantValues
): SceneNode | undefined {
  const wanted = Object.entries(values)
  return getComponentSetVariants(graph, setId)
    .filter(({ componentPropertyValues: has }) =>
      wanted.every(([name, value]) => has[name] === value)
    )
    .toSorted(compareCanvasPosition)
    .at(0)
}

/** The variant with these values, which must give every variant property one. */
export function findExactVariant(
  graph: SceneGraph,
  setId: string,
  values: VariantValues
): SceneNode | undefined {
  const names = getVariantDefinitions(graph, setId).map(({ name }) => name)
  if (!names.every((name) => Object.hasOwn(values, name))) return undefined
  const known = Object.fromEntries(names.map((name) => [name, values[name]]))
  return findVariantByValues(graph, setId, known)
}

export function getDefaultVariantForComponentSet(
  graph: SceneGraph,
  setId: string
): SceneNode | undefined {
  const set = getComponentSet(graph, setId)
  return set && defaultVariant(graph, set)
}

export function getComponentSetVariantConflicts(
  graph: SceneGraph,
  setId: string
): VariantConflict[] {
  const variants = getComponentSetVariants(graph, setId).map(({ id, ...variant }) => ({
    id,
    values: variantValues(graph, setId, variant)
  }))
  return Object.values(groupBy(variants, ({ values }) => JSON.stringify(values)))
    .filter((alike) => alike.length > 1)
    .map((alike) => ({ values: alike[0].values, componentIds: alike.map(({ id }) => id) }))
}

export function validateComponentSet(graph: SceneGraph, setId: string): VariantValidationIssue[] {
  const variants = getComponentSetVariants(graph, setId)
  const missing = getVariantDefinitions(graph, setId).map(
    ({ id, name }): VariantValidationIssue => ({
      kind: 'missing-value',
      propertyId: id,
      propertyName: name,
      componentIds: variants
        .filter((variant) => !variant.componentPropertyValues[name]?.trim())
        .map((variant) => variant.id)
    })
  )
  const duplicates = getComponentSetVariantConflicts(graph, setId).map(
    (conflict): VariantValidationIssue => ({ kind: 'duplicate-combination', ...conflict })
  )
  return [...missing.filter(({ componentIds }) => componentIds.length > 0), ...duplicates]
}
