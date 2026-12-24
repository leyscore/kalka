import { materializeComponentClosure } from '#fig/instance-overrides/component-closure'
import { interpretInstance } from '#fig/instance-overrides/interpret'
import { materializeInstance } from '#fig/instance-overrides/materialize-instance'
import type {
  InstanceOccurrence,
  InterpretInstanceOptions
} from '#fig/instance-overrides/occurrence/types'
import { mapInstanceSourceChildren } from '#fig/instance-overrides/source-children'
import type { ComponentPropRef } from '#fig/instance-overrides/types'

import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'
import { SceneGraph } from '@kalka/scene-graph'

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

/** The layers of an instance and of its component, in a document that has only them. */
export function instanceBeside(component: Layer, placed: Layer) {
  const layers = [component, placed]
  const graph = new SceneGraph()
  const [{ id: pageId }] = graph.getPages()
  const shown = shownBy(placed, layers)
  const closure = materializeComponentClosure(graph, pageId, documentOf(layers), shown)
  const ids = new Map([...closure].map(([id, { materialized }]) => [id, materialized.root.id]))
  const { root } = materializeInstance(graph, pageId, shown, ids, {
    sourceChildren: mapInstanceSourceChildren(shown, closure)
  })
  const componentId = ids.get(idOf(component)) ?? ''
  const [copies, sources] = [root.id, componentId].map((id) => graph.getChildren(id))
  return { graph, componentId, copies, sources, child: copies[0], source: sources[0] }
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
