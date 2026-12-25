import {
  behaviourProperties,
  readBehaviour,
  variantDefaultValue,
  type BehaviourKind,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { behaviourArgs, type BehaviourArgs, type BooleanArg } from '../args'
import type { StateCondition } from './types'

/** What each value of a variant property requires; a value not listed goes to `otherwise`. */
interface PropertyReading {
  known: Map<string, StateCondition | null>
  otherwise: (value: string) => StateCondition | null
}

/** What Reka and Radix put in `data-state` while one of their boolean props is on. */
const ON_STATES = new Map([
  ['checked', 'checked'],
  ['pressed', 'on'],
  ['open', 'open']
])

/** In these the keyboard focus goes to a thumb or an input, not to the root. */
export const FOCUSED_INSIDE: ReadonlySet<BehaviourKind> = new Set([
  'slider',
  'textField',
  'textarea',
  'numberField'
])

const asProp =
  (name: string) =>
  (value: string): StateCondition => ({ type: 'prop', name, value })

function readBoolean({ name, off }: BooleanArg): PropertyReading {
  const known = new Map([[off, null]])
  if (name === 'disabled') return { known, otherwise: () => ({ type: 'disabled' }) }
  const state = ON_STATES.get(name)
  return { known, otherwise: state ? () => ({ type: 'state', value: state }) : asProp(name) }
}

/** Hover, pressed, focus and disabled, as the behaviour maps them to the property's values. */
function readStates(
  set: SceneNode,
  { property, rest, disabled }: NonNullable<BehaviourArgs['states']>
): PropertyReading {
  const behaviour = readBehaviour(set)
  const known: PropertyReading['known'] = new Map()
  for (const state of ['hover', 'pressed', 'focus'] as const) {
    const value = behaviour?.states?.[state]
    if (behaviour === null || value === undefined) continue
    const within = state === 'focus' && FOCUSED_INSIDE.has(behaviour.kind)
    known.set(value, { type: 'interaction', state, ...(within ? { within } : {}) })
  }
  if (disabled !== undefined) known.set(disabled, { type: 'disabled' })
  known.set(rest, null)
  // A look the behaviour has no name for can still be asked for by name.
  return { known, otherwise: asProp(property) }
}

/**
 * Tells what must hold for a variant of `set` to show, one condition per property that is not at
 * its resting value. A variant lacking one of the set's properties gets null: there is no telling
 * when it would show.
 */
export function variantConditions(
  graph: SceneGraph,
  set: SceneNode
): (variant: SceneNode) => StateCondition[] | null {
  const args = behaviourArgs(graph, set)
  const readings = new Map<string, PropertyReading>()
  for (const definition of behaviourProperties(graph, set)) {
    const { type, name } = definition
    if (type !== 'VARIANT') continue
    const boolean = args?.booleans.get(name)
    if (boolean) readings.set(name, readBoolean(boolean))
    else if (args?.states?.property === name) readings.set(name, readStates(set, args.states))
    else if (args?.filled?.property === name)
      readings.set(name, {
        known: new Map([[args.filled.on, { type: 'filled' }]]),
        otherwise: () => null
      })
    else {
      const rest = variantDefaultValue(graph, set, definition)
      readings.set(name, { known: new Map([[rest, null]]), otherwise: asProp(name) })
    }
  }

  return ({ componentPropertyValues: values }) => {
    const conditions: StateCondition[] = []
    for (const [property, { known, otherwise }] of readings) {
      if (!Object.hasOwn(values, property)) return null
      const value = values[property]
      const condition = known.get(value) ?? (known.has(value) ? null : otherwise(value))
      if (condition) conditions.push(condition)
    }
    return conditions
  }
}
