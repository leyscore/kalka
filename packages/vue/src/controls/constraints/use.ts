import { computed } from 'vue'

import type { ConstraintType } from '@kalka/scene-graph'

import {
  isConstraintEligible,
  toggleConstraintPin,
  type ConstraintAxis,
  type ConstraintEdge
} from '#vue/controls/constraints/model'
import { useNodeProps } from '#vue/controls/node-props/use'

const FIELD = {
  horizontal: 'horizontalConstraint',
  vertical: 'verticalConstraint'
} as const satisfies Record<ConstraintAxis, string>

/** The constraints the selected layers share along each axis, and the edits of them. */
export function useConstraints() {
  const { store, nodes, isMulti, prop } = useNodeProps()
  const shared = { horizontal: prop(FIELD.horizontal), vertical: prop(FIELD.vertical) }
  const active = computed(() => {
    const layers = nodes.value
    return layers.length > 0 && layers.every((layer) => isConstraintEligible(store.graph, layer))
  })

  /** Sets one axis of every selected layer, as one undo step. */
  function setAxis(axis: ConstraintAxis, value: ConstraintType) {
    if (!active.value) return
    const label = `Change ${axis} constraint`
    const layers = nodes.value
    store.undo.runBatch(label, () => {
      for (const { id } of layers) store.updateNodeWithUndo(id, { [FIELD[axis]]: value }, label)
    })
  }

  const togglePin = (axis: ConstraintAxis, edge: ConstraintEdge, additive: boolean) =>
    setAxis(axis, toggleConstraintPin(shared[axis].value, edge, additive))

  return { active, isMulti, ...shared, setAxis, togglePin }
}
