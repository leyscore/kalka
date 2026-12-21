import type { VNode } from 'vue'

import type { ConstraintType } from '@kalka/scene-graph'

import type {
  ConstraintAxis,
  ConstraintEdge,
  ConstraintValue
} from '#vue/controls/constraints/model'

/** Edits of what the selected layers are pinned to; each is one step to undo. */
export interface ConstraintsControlActions {
  setHorizontal(constraint: ConstraintType): void
  setVertical(constraint: ConstraintType): void
  /** Keeps the layers centered along an axis. */
  setCenter(axis: ConstraintAxis): void
  /** Pins an edge or lets go of it; `additive` keeps the pin of the opposite edge. */
  togglePin(axis: ConstraintAxis, edge: ConstraintEdge, additive: boolean): void
}

export interface ConstraintsControlRootSlotProps extends Record<ConstraintAxis, ConstraintValue> {
  /** Whether every selected layer can be constrained. */
  active: boolean
  isMulti: boolean
  actions: ConstraintsControlActions
}

export interface ConstraintsControlRootSlots {
  /** The constraints the selected layers share, and the edits of them. */
  default(constraints: ConstraintsControlRootSlotProps): VNode[]
}
