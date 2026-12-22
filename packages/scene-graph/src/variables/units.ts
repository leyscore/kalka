import type { SceneNode } from '../types'
import { LENGTH_FIELDS } from './fields'

const SCALED_FIELDS = ['x', 'y', ...LENGTH_FIELDS] as const

/**
 * What to change for a scaled layer to keep following its variables. They still hold sizes for
 * the layer as it was, so the layer notes by how much to multiply each. An instance does so for
 * every field, since a property can bind its component's to a variable at any time.
 */
export function scaleVariableBindingUnits(node: SceneNode, factor: number): Partial<SceneNode> {
  const scaled = (
    scales: Partial<Record<string, number>>,
    isScaled: (field: string) => boolean
  ) => {
    const next = { ...scales }
    for (const field of SCALED_FIELDS)
      if (isScaled(field)) next[field] = (next[field] ?? 1) * factor
    return next
  }
  return {
    variableBindingScales: scaled(
      node.variableBindingScales,
      (field) => field in node.boundVariables
    ),
    variableAssignmentScales: scaled(node.variableAssignmentScales, () => node.type === 'INSTANCE')
  }
}
