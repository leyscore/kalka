import { identity } from 'es-toolkit/function'
import { omit, omitBy } from 'es-toolkit/object'
import { isEmptyObject, isNotNil, isUndefined } from 'es-toolkit/predicate'
import * as v from 'valibot'

import type { SceneGraph } from '../index'
import type { ComponentPropertyDefinition, SceneNode } from '../types'
import { BEHAVIOUR_KINDS, behaviourContract, type BehaviourKind } from './kinds'
import {
  behaviourProperties,
  emptyBehaviour,
  guessInteractionStates,
  type Behaviour,
  type BehaviourNumberSettings
} from './model'
import { interactionStateValues, isNumberRange } from './schema'

export type { BehaviourKind, BehaviourNumberSettings }

const name = v.string()
const optionalName = v.optional(name)
const optionalNumber = v.optional(v.number())

/** A property's name alone, or with the variant values that turn the control on and off. */
const valueSpec = v.union([name, v.object({ property: name, on: optionalName, off: optionalName })])
const numberSpec = v.object({
  min: optionalNumber,
  max: optionalNumber,
  step: optionalNumber,
  default: optionalNumber
})
const statesSpec = v.union([name, v.object({ property: name, ...interactionStateValues })])

/**
 * A behaviour as people and agents write it in scripts, tools and JSX. Where a stored behaviour
 * holds the ids of properties and slots, a spec holds their names.
 */
export const behaviourSpecSchema = v.object({
  kind: v.picklist(BEHAVIOUR_KINDS),
  values: v.optional(v.record(name, valueSpec)),
  numbers: v.optional(v.record(name, numberSpec)),
  parts: v.optional(v.record(name, name)),
  states: v.optional(statesSpec)
})

export type BehaviourSpec = v.InferOutput<typeof behaviourSpecSchema>

type PropertyType = ComponentPropertyDefinition['type']
interface OnOff {
  on?: string
  off?: string
}

const MEANS_ON = /^(on|true|yes|checked|pressed|open|selected|active)$/i
const MEANS_OFF = /^(off|false|no|unchecked|closed|default|inactive)$/i

/**
 * Which variant values turn a control on and off. Those that `explicit` leaves out are told by
 * their names, or else are the first value and the first other one.
 */
export function guessOnOff(options: readonly string[], explicit: OnOff = {}): OnOff {
  const [first] = options
  const on = explicit.on ?? options.find((option) => MEANS_ON.test(option.trim())) ?? first
  const off =
    explicit.off ??
    options.find((option) => MEANS_OFF.test(option.trim())) ??
    options.find((option) => option !== on)
  return { on, off }
}

function quoted(names: readonly string[]): string {
  return names.map((each) => `"${each}"`).join(', ')
}

function quotedIds(contracts: ReadonlyArray<{ id: string }>): string {
  return quoted(contracts.map(({ id }) => id))
}

/** Binds a new behaviour to a component's properties by name. Every error tells what exists. */
class SpecBinder {
  readonly behaviour: Behaviour
  private readonly contract: ReturnType<typeof behaviourContract>

  constructor(
    private readonly kind: BehaviourKind,
    private readonly properties: readonly ComponentPropertyDefinition[]
  ) {
    this.behaviour = emptyBehaviour(kind)
    this.contract = behaviourContract(kind)
  }

  private property(wanted: string, role: string, ...types: PropertyType[]) {
    const candidates = this.properties.filter(({ type }) => types.includes(type))
    const match = candidates.find((candidate) => candidate.name === wanted)
    if (match) return match
    const existing = quoted(candidates.map((candidate) => candidate.name)) || 'none'
    throw new Error(
      `${role} needs a ${types.join(' or ')} property named "${wanted}"; the component has ${existing}`
    )
  }

  bindValue(valueId: string, spec: v.InferOutput<typeof valueSpec>): void {
    const bindable = this.contract.values.filter(
      ({ type }) => type === 'boolean' || type === 'text'
    )
    const type = bindable.find(({ id }) => id === valueId)?.type
    const { property: wanted, ...explicit } = typeof spec === 'string' ? { property: spec } : spec
    if (!type) {
      const existing = quotedIds(bindable)
      throw new Error(
        `A ${this.kind} has no boolean or text value "${valueId}"; it has ${existing}`
      )
    }
    if (type === 'text') {
      this.behaviour.texts[valueId] = { propertyId: this.property(wanted, valueId, 'TEXT').id }
      return
    }
    const property = this.property(wanted, valueId, 'VARIANT', 'BOOLEAN')
    this.behaviour.booleans[valueId] =
      property.type === 'BOOLEAN'
        ? { propertyId: property.id }
        : { propertyId: property.id, ...SpecBinder.variantValues(property, explicit) }
  }

  private static variantValues(
    { name: propertyName, variantOptions = [] }: ComponentPropertyDefinition,
    explicit: OnOff
  ): OnOff {
    const values = guessOnOff(variantOptions, explicit)
    const unknown = [values.on, values.off]
      .filter(isNotNil)
      .find((value) => !variantOptions.includes(value))
    if (unknown === undefined) return values
    throw new Error(
      `"${propertyName}" has no value "${unknown}"; it has ${variantOptions.join(', ')}`
    )
  }

  bindNumber(valueId: string, spec: v.InferOutput<typeof numberSpec>): void {
    const numbers = this.contract.values.filter(({ type }) => type === 'number')
    if (!numbers.some(({ id }) => id === valueId)) {
      const existing = quotedIds(numbers)
      throw new Error(`A ${this.kind} has no number value "${valueId}"; it has ${existing}`)
    }
    const range = { ...this.behaviour.numbers[valueId], ...omitBy(spec, isUndefined) }
    if (!isNumberRange(range)) {
      throw new Error(`"${valueId}" needs max above min and a positive step`)
    }
    this.behaviour.numbers[valueId] = range
  }

  bindPart(partId: string, slotName: string): void {
    const { parts } = this.contract
    if (!parts.some(({ id }) => id === partId)) {
      throw new Error(`A ${this.kind} has no part "${partId}"; it has ${quotedIds(parts)}`)
    }
    const { id } = this.property(slotName, partId, 'SLOT')
    const bound = this.behaviour.parts
    const other = Object.keys(bound).find((each) => bound[each] === id)
    if (other) throw new Error(`"${slotName}" is already the ${other}; a slot draws one part`)
    bound[partId] = id
  }

  bindStates(spec: v.InferOutput<typeof statesSpec>): void {
    const { property: wanted, ...explicit } = typeof spec === 'string' ? { property: spec } : spec
    const { id, variantOptions = [] } = this.property(wanted, 'states', 'VARIANT')
    const guessed = guessInteractionStates(id, variantOptions)
    this.behaviour.states = { ...guessed, ...omitBy(explicit, isUndefined) }
  }
}

/** The behaviour to store for a spec, or an error that tells which name the component lacks. */
export function behaviourFromSpec(
  graph: SceneGraph,
  owner: SceneNode,
  { kind, values = {}, numbers = {}, parts = {}, states }: BehaviourSpec
): Behaviour {
  const binder = new SpecBinder(kind, behaviourProperties(graph, owner))
  for (const [id, value] of Object.entries(values)) binder.bindValue(id, value)
  for (const [id, range] of Object.entries(numbers)) binder.bindNumber(id, range)
  for (const [id, slotName] of Object.entries(parts)) binder.bindPart(id, slotName)
  if (states !== undefined) binder.bindStates(states)
  return binder.behaviour
}

/** The spec that a stored behaviour reads as, without what follows a property that is gone. */
export function behaviourToSpec(
  graph: SceneGraph,
  owner: SceneNode,
  { kind, booleans, texts, numbers, parts, states }: Behaviour
): BehaviourSpec {
  const names = new Map(behaviourProperties(graph, owner).map((each) => [each.id, each.name]))
  /** Each binding as the spec writes it, given the name of its property. */
  const written = <T, S>(
    bindings: Record<string, T>,
    idOf: (binding: T) => string,
    write: (property: string, binding: T) => S
  ): Record<string, S> => {
    const result: Record<string, S> = {}
    for (const [id, binding] of Object.entries(bindings)) {
      const property = names.get(idOf(binding))
      if (property) result[id] = write(property, binding)
    }
    return result
  }

  const spec: BehaviourSpec = { kind }
  const values: BehaviourSpec['values'] = {
    ...written(
      booleans,
      ({ propertyId }) => propertyId,
      (property, { on, off }) => (on || off ? { property, on, off } : property)
    ),
    ...written(texts, ({ propertyId }) => propertyId, identity)
  }
  const slots = written(parts, identity, identity)
  const property = states && names.get(states.propertyId)
  // A spec leaves out what the control does not have, rather than write it empty.
  if (!isEmptyObject(values)) spec.values = values
  if (!isEmptyObject(numbers)) spec.numbers = structuredClone(numbers)
  if (!isEmptyObject(slots)) spec.parts = slots
  if (property) spec.states = { ...omitBy(omit(states, ['propertyId']), isUndefined), property }
  return spec
}
