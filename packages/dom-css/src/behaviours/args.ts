import {
  behaviourProperties,
  readBehaviour,
  type Behaviour,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

/** A true/false prop drawn by a variant property with one value for each. */
export interface BooleanArg {
  /** What Reka and Radix call it, such as `checked`, `open` or `disabled`. */
  name: string
  on: string
  off: string
}

/** How a component set with a behaviour is driven: which variant property draws what. */
export interface BehaviourArgs {
  /** The true/false props, keyed by the variant property drawing each. */
  booleans: Map<string, BooleanArg>
  /**
   * The property for hover, pressed and focus, which come from the pointer and the keyboard and
   * so are no prop. `rest` is its value with none of them; `disabled`, where the set draws that
   * here too, is the one the disabled prop picks.
   */
  states?: { property: string; rest: string; disabled?: string }
  /** The property for a field holding text, which follows what is typed and so is no prop. */
  filled?: { property: string; on: string; off: string }
}

/** The behaviour's own value, `value`, goes by the name its kind of control uses. */
const propName = (kind: Behaviour['kind'], valueId: string) => {
  if (valueId !== 'value') return valueId
  return kind === 'toggle' ? 'pressed' : 'checked'
}

/**
 * Reads the props of a component set off its behaviour, or null when it has none. A value counts
 * only if a variant property draws it both ways, and as a prop only if that property has no
 * third option, which a true/false prop could not reach.
 */
export function behaviourArgs(graph: SceneGraph, set: SceneNode): BehaviourArgs | null {
  const behaviour = readBehaviour(set)
  if (!behaviour) return null
  const variantProperties = new Map(
    behaviourProperties(graph, set)
      .filter(({ type }) => type === 'VARIANT')
      .map((property) => [property.id, property])
  )

  const args: BehaviourArgs = { booleans: new Map() }
  for (const [valueId, { propertyId, on, off }] of Object.entries(behaviour.booleans)) {
    const property = variantProperties.get(propertyId)
    if (!property || on === undefined || off === undefined) continue
    if (valueId === 'filled') {
      args.filled = { property: property.name, on, off }
      continue
    }
    const options = new Set(property.variantOptions)
    if (options.size === 2 && options.has(on) && options.has(off))
      args.booleans.set(property.name, { name: propName(behaviour.kind, valueId), on, off })
  }

  const { states } = behaviour
  const drawingStates = states && variantProperties.get(states.propertyId)
  if (drawingStates) {
    const { name: property, defaultValue } = drawingStates
    args.states = { property, rest: states.rest ?? defaultValue, disabled: states.disabled }
  }
  return args
}
