import type { ComponentPropertyDefinition, SceneNode } from '@kalka/scene-graph'

type Field = SceneNode['componentPropertyReferences'][number]['field']

type Property = [
  id: string,
  type: ComponentPropertyDefinition['type'],
  defaultValue: string,
  more?: Pick<Partial<ComponentPropertyDefinition>, 'name' | 'variantOptions'>
]

/** Properties for a component to define, named by their ids unless they get a name. */
export const defines = (...properties: Property[]): Partial<SceneNode> => ({
  componentPropertyDefinitions: properties.map(([id, type, defaultValue, more]) => ({
    id,
    name: id,
    type,
    defaultValue,
    ...more
  }))
})

/** Has a field of a layer set by a property. */
export const drivenBy = (propertyId: string, field: Field): Partial<SceneNode> => ({
  componentPropertyReferences: [{ propertyId, field }]
})

/** The values that an instance gives to properties. */
export const assigns = (values: Record<string, string>): Partial<SceneNode> => ({
  componentPropertyAssignments: values
})
