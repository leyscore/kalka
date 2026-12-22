import { uniq } from 'es-toolkit/array'

import type { ComponentPropertyDefinition, SceneNode } from './types'
import { buildVariantName, parseVariantName } from './variant-name'

type NamedLayer = Pick<SceneNode, 'id' | 'name'>
type PropertyValues = SceneNode['componentPropertyValues']

export interface DerivedVariantProperties {
  definitions: ComponentPropertyDefinition[]
  /** What each component becomes as a variant of the set. */
  variants: Map<string, Pick<SceneNode, 'componentPropertyValues' | 'name'>>
}

/** Each property with the values its variants give it, in the order they first come up. */
function defineProperties(
  names: readonly string[],
  values: readonly PropertyValues[],
  createPropertyId: () => string
): ComponentPropertyDefinition[] {
  return names.map((name) => {
    const variantOptions = uniq(values.map((each) => each[name] ?? ''))
    const [defaultValue = ''] = variantOptions
    return { id: createPropertyId(), name, type: 'VARIANT', defaultValue, variantOptions }
  })
}

function deriveProperties(
  components: readonly NamedLayer[],
  names: readonly string[],
  values: readonly PropertyValues[],
  nameVariant: (values: PropertyValues) => string,
  createPropertyId: () => string
): DerivedVariantProperties {
  const variants: DerivedVariantProperties['variants'] = new Map()
  components.forEach(({ id }, index) => {
    const own = values[index]
    const componentPropertyValues = Object.fromEntries(names.map((name) => [name, own[name] ?? '']))
    const name = nameVariant(componentPropertyValues)
    variants.set(id, { componentPropertyValues, name })
  })
  return { definitions: defineProperties(names, values, createPropertyId), variants }
}

/**
 * Properties from names such as `Button/Primary/Large`, where each level below the first is one.
 * Null when a name has no level, or not as many as the others.
 */
export function deriveSlashVariantProperties(
  components: readonly NamedLayer[],
  createPropertyId: () => string
): DerivedVariantProperties | null {
  const levels = components.map(({ name }) => name.split('/').slice(1))
  const [first = []] = levels
  if (first.length === 0 || levels.some(({ length }) => length !== first.length)) return null
  // Figma calls the first one Variant and only numbers the others.
  const names = first.map((_, index) => (index === 0 ? 'Variant' : `Property ${index + 1}`))
  const values = levels.map((level) =>
    Object.fromEntries(names.map((name, index) => [name, level[index].trim()]))
  )
  const nameVariant = (own: PropertyValues) => Object.values(own).join(', ')
  return deriveProperties(components, names, values, nameVariant, createPropertyId)
}

/**
 * Properties from names such as `State=On, Size=Large`, which Figma gives to variants. Null when a
 * component names none; one that names only some gets empty values for the rest.
 */
export function deriveNamedVariantProperties(
  components: readonly NamedLayer[],
  createPropertyId: () => string
): DerivedVariantProperties | null {
  const values = components.map(({ name }) => parseVariantName(name))
  const named = values.map((own) => Object.keys(own))
  if (named.some(({ length }) => length === 0)) return null
  return deriveProperties(
    components,
    uniq(named.flat()),
    values,
    buildVariantName,
    createPropertyId
  )
}

/** Properties for a set made from these components, however their names tell them apart. */
export function deriveVariantProperties(
  components: readonly NamedLayer[],
  createPropertyId: () => string
): DerivedVariantProperties | null {
  const fromPaths = deriveSlashVariantProperties(components, createPropertyId)
  return fromPaths ?? deriveNamedVariantProperties(components, createPropertyId)
}
