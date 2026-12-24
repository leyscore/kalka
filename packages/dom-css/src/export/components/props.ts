import type { BehaviourArgs } from '#dom-css/behaviours/args'
import type { StateElement } from '#dom-css/behaviours/states/types'
import { claimName, identifierName } from '#dom-css/names'
import { compact } from 'es-toolkit/array'
import { camelCase } from 'es-toolkit/string'

import {
  behaviourProperties,
  type ComponentPropertyDefinition,
  type ComponentPropertyReferenceField,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import type { LayerRoles, VariantLayers } from './roles'
import type { ComponentProp, LayerRole } from './types'

type PropertyType = ComponentPropertyDefinition['type']

/** Property types in the order their props go in, with a name for a prop that comes out nameless. */
const NAMELESS = [
  ['VARIANT', 'Prop'],
  ['TEXT', 'Text'],
  ['BOOLEAN', 'Shown'],
  ['SLOT', 'Content']
] as const satisfies readonly (readonly [PropertyType, string])[]

/** How layers are bound to the props that are not variants, and what that makes a layer do. */
const BOUND: Partial<
  Record<
    ComponentProp['type'],
    { field: ComponentPropertyReferenceField; role: (name: string) => LayerRole }
  >
> = {
  text: { field: 'TEXT', role: (text) => ({ text }) },
  boolean: { field: 'VISIBLE', role: (shownBy) => ({ shownBy }) },
  slot: { field: 'SLOT_CONTENT', role: (slot) => ({ slot }) }
}

function makeProp(name: string, definition: ComponentPropertyDefinition): ComponentProp | null {
  const { id, name: property, defaultValue, variantOptions = [] } = definition
  if (definition.type === 'TEXT') return { type: 'text', name, id, property, default: defaultValue }
  if (definition.type === 'BOOLEAN')
    return { type: 'boolean', name, id, property, default: defaultValue === 'true' }
  if (definition.type === 'SLOT') return { type: 'slot', name, id, property }
  if (definition.type !== 'VARIANT') return null
  return {
    type: 'variant',
    name,
    property,
    options: compact(variantOptions),
    default: defaultValue
  }
}

/** The properties of the design that the behaviour drives, so that they are no props. */
export interface DrivenProperties {
  args: BehaviourArgs
  /** The id of the text property that a field's input shows. */
  inputText: string | undefined
}

/** The component's properties as props under names not in `taken`, one type after another. */
export function componentProps(
  graph: SceneGraph,
  owner: SceneNode,
  { args, inputText }: DrivenProperties,
  taken: Set<string>
): ComponentProp[] {
  const driven = new Set([...args.booleans.keys(), args.states?.property, args.filled?.property])
  const free = behaviourProperties(graph, owner).filter(({ id, type, name }) =>
    type === 'VARIANT' ? !driven.has(name) : id !== inputText
  )
  return NAMELESS.flatMap(([type, fallback]) => {
    const definitions = free.filter((definition) => definition.type === type)
    return compact(
      definitions.map((definition) => {
        const name = claimName(camelCase(identifierName(definition.name, fallback)), taken)
        return makeProp(name, definition)
      })
    )
  })
}

/** The property a layer is bound to in the first variant that binds it to one of `wanted`. */
function boundProperty(
  layers: readonly SceneNode[],
  field: ComponentPropertyReferenceField,
  wanted: { has: (id: string) => boolean }
): string | undefined {
  for (const { componentPropertyReferences } of layers) {
    const id = componentPropertyReferences.find((it) => it.field === field)?.propertyId
    if (id !== undefined && wanted.has(id)) return id
  }
  return undefined
}

/**
 * Tells every layer which props it answers to. A slot's frame that draws a part of the control,
 * such as a switch's thumb, stays that part and takes no content.
 */
export function bindProps(
  props: readonly ComponentProp[],
  elements: readonly StateElement[],
  layers: VariantLayers,
  roles: LayerRoles
): void {
  for (const type of ['text', 'boolean', 'slot'] as const) {
    const names = new Map(props.flatMap((it) => (it.type === type ? [[it.id, it.name]] : [])))
    const binding = BOUND[type]
    if (names.size === 0 || !binding) continue
    for (const element of elements) {
      const { part, value } = roles.of(element)
      if (type === 'slot' && part && value === undefined) continue
      const name = names.get(boundProperty(layers.at(element), binding.field, names) ?? '')
      if (name) roles.add(element, binding.role(name))
    }
  }
}

/** The layers that show a field's text, which its input takes the place of. */
export const inputTextLayers = (
  elements: readonly StateElement[],
  layers: VariantLayers,
  inputText: string | undefined
): StateElement[] =>
  inputText === undefined
    ? []
    : elements.filter((it) => boundProperty(layers.at(it), 'TEXT', new Set([inputText])))
