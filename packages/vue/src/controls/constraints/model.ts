import type { ConstraintType, SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { MIXED } from '#vue/controls/node-props/use'

export type ConstraintAxis = 'horizontal' | 'vertical'
export type ConstraintEdge = 'leading' | 'trailing'
export type ConstraintValue = ConstraintType | typeof MIXED

/** What a constraint holds on to: one edge, both, the middle, or the layer's share of its frame. */
export interface ConstraintPins extends Record<ConstraintEdge, boolean> {
  center: boolean
  scale: boolean
}

const PINNING_PARENTS: ReadonlySet<SceneNode['type']> = new Set([
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE'
])

/** Whether a frame places this layer by its constraints, rather than by its flow. */
export function isConstraintEligible(graph: SceneGraph, node: SceneNode): boolean {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  if (!parent || node.type === 'GROUP' || !PINNING_PARENTS.has(parent.type)) return false
  return node.layoutPositioning === 'ABSOLUTE' || parent.layoutMode === 'NONE'
}

export function constraintPins(value: ConstraintValue): ConstraintPins {
  const both = value === 'STRETCH'
  return {
    leading: both || value === 'MIN',
    trailing: both || value === 'MAX',
    center: value === 'CENTER',
    scale: value === 'SCALE'
  }
}

/**
 * The constraint after a click on an edge's pin: that edge alone, or with `additive` that edge
 * switched and the opposite one kept. A layer let go of on both sides stays centered.
 */
export function toggleConstraintPin(
  value: ConstraintValue,
  edge: ConstraintEdge,
  additive: boolean
): ConstraintType {
  const pins = constraintPins(additive ? value : 'CENTER')
  pins[edge] = !pins[edge]
  const { leading, trailing } = pins
  if (leading) return trailing ? 'STRETCH' : 'MIN'
  return trailing ? 'MAX' : 'CENTER'
}
