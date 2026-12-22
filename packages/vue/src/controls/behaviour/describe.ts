import {
  behaviourContract,
  behaviourProperties,
  booleanBinding,
  DEFAULT_NUMBER_SETTINGS,
  INTERACTION_STATES,
  missingBindings,
  partBinding,
  textBinding,
  type Behaviour,
  type ComponentPropertyType,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import type { BehaviourControl, BehaviourValueControl } from '#vue/controls/behaviour/types'

/** Lays a behaviour out for the panel: each role of its contract with what plays it. */
export function describeBehaviour(
  graph: SceneGraph,
  owner: SceneNode,
  behaviour: Behaviour
): BehaviourControl {
  const { kind, numbers, parts, states } = behaviour
  const contract = behaviourContract(kind)
  const properties = behaviourProperties(graph, owner)
  const candidates = (...types: ComponentPropertyType[]) =>
    properties
      .filter(({ type }) => types.includes(type))
      .map(({ id, name, variantOptions: values = [] }) => ({ id, name, values }))

  function describeValue({
    id,
    type,
    required
  }: (typeof contract.values)[number]): BehaviourValueControl[] {
    switch (type) {
      case 'boolean': {
        const { propertyId = null, on, off } = booleanBinding(behaviour, id) ?? {}
        const options = candidates('VARIANT', 'BOOLEAN')
        return [{ id, type, required, propertyId, on, off, options }]
      }
      case 'text': {
        const propertyId = textBinding(behaviour, id) ?? null
        return [{ id, type, required, propertyId, options: candidates('TEXT') }]
      }
      case 'number':
        return [{ id, type, ...(numbers[id] ?? DEFAULT_NUMBER_SETTINGS) }]
      default:
        return []
    }
  }

  return {
    kind,
    values: contract.values.flatMap(describeValue),
    parts: contract.parts.map(({ id, required }) => {
      // A slot is one part only, so those of the other parts are not offered.
      const isOther = (slotId: string) =>
        Object.entries(parts).some(([part, slot]) => part !== id && slot === slotId)
      return {
        id,
        required,
        propertyId: partBinding(behaviour, id) ?? null,
        options: candidates('SLOT').filter((slot) => !isOther(slot.id))
      }
    }),
    states: {
      propertyId: states?.propertyId ?? null,
      values: Object.fromEntries(
        INTERACTION_STATES.map((state) => [state, states?.[state]]).filter(([, value]) => value)
      ),
      options: candidates('VARIANT')
    },
    missing: missingBindings(graph, owner, behaviour)
  }
}
