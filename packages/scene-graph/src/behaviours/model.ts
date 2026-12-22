import { uniqBy } from 'es-toolkit/array'
import { mapValues } from 'es-toolkit/object'

import { resolvedVariantDefinition } from '../components/variants'
import type { SceneGraph } from '../index'
import { readPluginData, withPluginData } from '../plugin-data/field'
import { KALKA_PLUGIN_DATA } from '../plugin-data/fields'
import type { ComponentPropertyDefinition, SceneNode } from '../types'
import {
  behaviourContract,
  INTERACTION_STATES,
  type BehaviourKind,
  type InteractionState
} from './kinds'
import type {
  Behaviour,
  BehaviourBooleanBinding,
  BehaviourInteractionStates,
  BehaviourNumberSettings
} from './schema'

export type {
  Behaviour,
  BehaviourBooleanBinding,
  BehaviourInteractionStates,
  BehaviourNumberSettings
} from './schema'
export { isNumberRange } from './schema'

export const DEFAULT_NUMBER_SETTINGS: BehaviourNumberSettings = {
  min: 0,
  max: 100,
  step: 1,
  default: 50
}

/** What a record holds for an id, which can be a word every object answers to, like `toString`. */
function entryOf<T>(record: Record<string, T>, id: string): T | undefined {
  return Object.hasOwn(record, id) ? record[id] : undefined
}

export function booleanBinding(
  { booleans }: Behaviour,
  valueId: string
): BehaviourBooleanBinding | undefined {
  return entryOf(booleans, valueId)
}

/** The text property that a text value follows. */
export function textBinding({ texts }: Behaviour, valueId: string): string | undefined {
  return entryOf(texts, valueId)?.propertyId
}

/** The slot property that holds a part. */
export function partBinding({ parts }: Behaviour, partId: string): string | undefined {
  return entryOf(parts, partId)
}

export function numberSettings(
  { numbers }: Behaviour,
  valueId: string
): BehaviourNumberSettings | undefined {
  return entryOf(numbers, valueId)
}

/** The behaviour as it is when a person first picks a kind: nothing is bound yet. */
export function emptyBehaviour(kind: BehaviourKind): Behaviour {
  const numbers: Behaviour['numbers'] = {}
  for (const { id, type } of behaviourContract(kind).values) {
    if (type === 'number') numbers[id] = { ...DEFAULT_NUMBER_SETTINGS }
  }
  return { kind, booleans: {}, texts: {}, numbers, parts: {} }
}

/** The layer that keeps the behaviour of a main component: its set, when it is a variant. */
export function behaviourOwner(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  if (node.type !== 'COMPONENT') return node.type === 'COMPONENT_SET' ? node : undefined
  const holder = graph.getNode(node.parentId ?? '')
  return holder?.type === 'COMPONENT_SET' ? holder : node
}

/** The behaviour that a component or a set keeps, or null when it has none that can be read. */
export function readBehaviour({ pluginData }: SceneNode): Behaviour | null {
  return readPluginData(pluginData, KALKA_PLUGIN_DATA.behaviour) ?? null
}

/** The plugin data that gives `owner` this behaviour, or takes its own away for null. */
export function withBehaviour(
  { pluginData }: SceneNode,
  behaviour: Behaviour | null
): SceneNode['pluginData'] {
  return withPluginData(pluginData, KALKA_PLUGIN_DATA.behaviour, behaviour ?? undefined)
}

/**
 * The properties a behaviour can follow. A set offers its own, with the variant values that its
 * variants really have, then those that only its variants define.
 */
export function behaviourProperties(
  graph: SceneGraph,
  owner: SceneNode
): ComponentPropertyDefinition[] {
  const own = owner.componentPropertyDefinitions
  if (owner.type !== 'COMPONENT_SET') return uniqBy(own, ({ id }) => id)
  const offered = own.map((definition) => resolvedVariantDefinition(graph, owner, definition))
  for (const variantId of owner.childIds) {
    offered.push(...(graph.getNode(variantId)?.componentPropertyDefinitions ?? []))
  }
  return uniqBy(offered, ({ id }) => id)
}

interface Requirement {
  id: string
  propertyId: string | undefined
  types: ReadonlyArray<ComponentPropertyDefinition['type']>
}

/** Everything that has to follow a property, and the types of property it can follow. */
function* requirementsOf(behaviour: Behaviour): Generator<Requirement> {
  const { values, parts } = behaviourContract(behaviour.kind)
  for (const { id, type, required } of values) {
    if (required && type === 'text') {
      yield { id, propertyId: textBinding(behaviour, id), types: ['TEXT'] }
    }
    if (required && type === 'boolean') {
      const propertyId = booleanBinding(behaviour, id)?.propertyId
      yield { id, propertyId, types: ['VARIANT', 'BOOLEAN'] }
    }
  }
  for (const { id, required } of parts) {
    if (required) yield { id, propertyId: partBinding(behaviour, id), types: ['SLOT'] }
  }
  // States are never required, but ones that lost their property no longer work.
  const { states } = behaviour
  if (states) yield { id: 'states', propertyId: states.propertyId, types: ['VARIANT'] }
}

/**
 * The ids of the values and parts that keep a behaviour from working, because the property they
 * need was never bound or has left the component; `states` stands for the interaction states.
 */
export function missingBindings(
  graph: SceneGraph,
  owner: SceneNode,
  behaviour: Behaviour
): string[] {
  const properties = behaviourProperties(graph, owner)
  return Array.from(requirementsOf(behaviour))
    .filter(({ propertyId, types }) => {
      const property = propertyId ? properties.find(({ id }) => id === propertyId) : undefined
      return !property || !types.includes(property.type)
    })
    .map(({ id }) => id)
}

/** The words that designers name each state with. */
const STATE_WORDS: Record<InteractionState, RegExp> = {
  rest: /^(default|rest|idle|normal|enabled)$/i,
  hover: /^(hover|hovered|hovering)$/i,
  pressed: /^(pressed|pressing|active|down)$/i,
  focus: /^(focus|focused|focus[ -]visible)$/i,
  disabled: /^(disabled|inactive)$/i
}

/** Interaction states on a variant property, each given the first value named after it. */
export function guessInteractionStates(
  propertyId: string,
  values: readonly string[]
): BehaviourInteractionStates {
  const guess: BehaviourInteractionStates = { propertyId }
  for (const state of INTERACTION_STATES) {
    const value = values.find((name) => STATE_WORDS[state].test(name.trim()))
    if (value) guess[state] = value
  }
  return guess
}

/**
 * The behaviour once the properties it follows have new ids. Writing a format such as `.fig`,
 * where ids are GUIDs, renames them.
 */
export function renameBehaviourProperties(
  behaviour: Behaviour,
  rename: (propertyId: string) => string
): Behaviour {
  const renamed = <T extends { propertyId: string }>(binding: T): T => ({
    ...binding,
    propertyId: rename(binding.propertyId)
  })
  const { booleans, texts, parts, states } = behaviour
  const result: Behaviour = {
    ...behaviour,
    booleans: mapValues(booleans, renamed),
    texts: mapValues(texts, renamed),
    parts: mapValues(parts, rename)
  }
  if (states) result.states = renamed(states)
  return result
}
