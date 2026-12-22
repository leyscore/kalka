import type { ComponentPropDef, ComponentPropRef } from '#fig/instance-overrides/types'

import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'

/** What a file can write of a property, more of it than reading an instance needs. */
type WrittenProperty = ComponentPropDef & {
  preferredValues?: {
    instanceSwapValues?: Partial<Record<'type' | 'key' | 'version', string>>[]
  }
}

/** The properties that a record defines and those it follows, which its own type leaves unknown. */
export const propertiesOf = ({ componentPropDefs, componentPropRefs }: NodeChange) => ({
  defined: (componentPropDefs ?? []) as WrittenProperty[],
  followed: (componentPropRefs ?? []) as ComponentPropRef[]
})

const BOUND_FIELD_TYPES = {
  VISIBLE: 'BOOLEAN',
  TEXT_DATA: 'STRING',
  OVERRIDDEN_SYMBOL_ID: 'SYMBOL_ID',
  SLOT_CONTENT_ID: 'SLOT_CONTENT_ID'
} as const

/** A layer's binding to a component property, written as Figma does: in its parameter map. */
export function propertyBinding(
  defId: GUID,
  field: keyof typeof BOUND_FIELD_TYPES
): Pick<NodeChange, 'parameterConsumptionMap'> {
  return {
    parameterConsumptionMap: {
      entries: [
        {
          variableField: field,
          variableData: {
            value: { propRefValue: { defId } },
            dataType: 'PROP_REF',
            resolvedDataType: BOUND_FIELD_TYPES[field]
          }
        }
      ]
    }
  }
}
