import type { Editor } from '@kalka/core/editor'

/** The name and value Figma gives a new variant property. */
const NEW_PROPERTY = 'Property'
const NEW_PROPERTY_VALUE = 'Default'

/** The first of Property 1, Property 2, … that is free. */
function freePropertyName(names: ReadonlySet<string>): string {
  let number = 1
  while (names.has(`${NEW_PROPERTY} ${number}`)) number++
  return `${NEW_PROPERTY} ${number}`
}

/** The edits of a component set's variant properties. Without a set they do nothing. */
export function variantPropertyEdits(editor: Editor, componentSetId: () => string | undefined) {
  /** Turns an edit of a given set into an edit of the current one. */
  function onSet<Args extends unknown[]>(edit: (setId: string, ...args: Args) => boolean) {
    return (...args: Args): boolean => {
      const setId = componentSetId()
      return setId !== undefined && edit(setId, ...args)
    }
  }

  return {
    /** Adds a property and returns its id, so its name can be edited right away. */
    addProperty: (name?: string, initialValue = NEW_PROPERTY_VALUE): string | undefined => {
      const setId = componentSetId()
      if (!setId) return undefined
      const properties = editor.graph.getNode(setId)?.componentPropertyDefinitions ?? []
      const taken = new Set(properties.map((property) => property.name))
      return editor.addPropertyDefinition(
        setId,
        name ?? freePropertyName(taken),
        'VARIANT',
        initialValue
      )
    },
    renameProperty: onSet((setId, propertyId: string, name: string) =>
      editor.renamePropertyDefinition(setId, propertyId, name)
    ),
    removeProperty: onSet((setId, propertyId: string) =>
      editor.removePropertyDefinition(setId, propertyId)
    ),
    reorderProperties: onSet((setId, propertyIds: string[]) =>
      editor.reorderPropertyDefinitions(setId, propertyIds)
    ),
    addValue: onSet((setId, propertyId: string, value: string) =>
      editor.addVariantValue(setId, propertyId, value)
    ),
    renameValue: onSet((setId, propertyId: string, previous: string, value: string) =>
      editor.renameVariantValue(setId, propertyId, previous, value)
    ),
    /** Removes a value; its variants take `replacement`. */
    removeValue: (propertyId: string, value: string, replacement?: string) => {
      const setId = componentSetId()
      return setId ? editor.removeVariantValue(setId, propertyId, value, replacement) : undefined
    },
    reorderValues: onSet((setId, propertyId: string, values: string[]) =>
      editor.reorderVariantValues(setId, propertyId, values)
    )
  }
}
