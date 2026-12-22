import type { NodeChange } from '@kalka/kiwi/fig/codec'

import type {
  ComponentPropAssignment,
  ComponentPropDef,
  ComponentPropRef
} from '../instance-overrides/types'

/** The fields of a layer that can follow a property. */
const FOLLOWING = new Set(['TEXT_DATA', 'VISIBLE', 'SLOT_CONTENT_ID', 'OVERRIDDEN_SYMBOL_ID'])

type SavedDefinition = ComponentPropDef & Pick<ComponentPropAssignment, 'varValue'>

/** Figma writes a property's default as a variable's value would be; this gives it as a value. */
function readDefault(definition: SavedDefinition): void {
  const current = definition.varValue?.value
  if (definition.initialValue || !current) return
  const { symbolIdValue, ...value } = current
  const component = symbolIdValue?.guid
  definition.initialValue = structuredClone(component ? { guidValue: component } : value)
}

/**
 * Writes a record's properties in place in the one form the rest of the reading knows.
 *
 * What a layer follows is only in its map of parameters: Figma draws nothing for an older
 * `componentPropRefs`, whether or not the map says the same.
 */
export function normalizeComponentPropertyRecords(record: NodeChange): void {
  const definitions = (record.componentPropDefs ?? []) as SavedDefinition[]
  definitions.forEach(readDefault)
  const followed = (record.parameterConsumptionMap?.entries ?? []).flatMap(
    ({ variableField: field, variableData }): ComponentPropRef[] => {
      const property = variableData?.value?.propRefValue?.defId
      const follows = variableData?.dataType === 'PROP_REF' && property && field
      return follows && FOLLOWING.has(field)
        ? [{ defID: { ...property }, componentPropNodeField: field }]
        : []
    }
  )
  if (followed.length > 0) record.componentPropRefs = followed
  else Reflect.deleteProperty(record, 'componentPropRefs')
}
