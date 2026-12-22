import { interpretInstance } from '#fig/instance-overrides/interpret'
import type {
  InstanceOccurrence,
  InterpretInstanceOptions
} from '#fig/instance-overrides/occurrence/types'
import type { ComponentPropRef } from '#fig/instance-overrides/types'

import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'

import { documentOf, idOf, type Layer } from './records'

/** What an instance shows, in a document that holds `layers`. */
export function shownBy(instance: Layer, layers: Layer[], options?: InterpretInstanceOptions) {
  return interpretInstance(documentOf(layers), idOf(instance), options)
}

/** What is shown of a record, reached by going in through the records on the way. */
export function inside(shown: InstanceOccurrence, ...path: Layer[]): InstanceOccurrence {
  return path.reduce((around, step) => {
    const found = around.children.find(({ sourceId }) => sourceId === idOf(step))
    if (!found) throw new Error(`Nothing is shown of ${step.record.name}`)
    return found
  }, shown)
}

export const charactersOf = ({ properties }: InstanceOccurrence) => properties.textData?.characters

/** Text as a record or an override has it. */
export const written = (characters: string) => ({ textData: { characters } })

/** Shows another component in place of the one an instance was made of. */
export const swappedFor = ({ record }: Layer) => ({ overriddenSymbolID: record.guid })

export interface Property {
  id: GUID
  type: 'BOOL' | 'TEXT' | 'INSTANCE_SWAP'
  initialValue: { boolValue?: boolean; textValue?: string; guidValue?: GUID }
}

export const define = (...properties: Property[]): NodeChange => ({
  componentPropDefs: properties.map((property) => ({ name: property.type, ...property }))
})

const FIELDS = {
  BOOL: 'VISIBLE',
  TEXT: 'TEXT_DATA',
  INSTANCE_SWAP: 'OVERRIDDEN_SYMBOL_ID'
} as const

/** Ties a layer to properties, by the list that older files have for that. */
export const tiedTo = (...properties: Property[]): { componentPropRefs: ComponentPropRef[] } => ({
  componentPropRefs: properties.map(({ id, type }) => ({
    defID: id,
    componentPropNodeField: FIELDS[type]
  }))
})

export const assign = (...values: Array<[Property, Property['initialValue']]>) => ({
  componentPropAssignments: values.map(([{ id }, value]) => ({ defID: id, value }))
})
