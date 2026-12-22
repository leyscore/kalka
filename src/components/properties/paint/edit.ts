import type { Color } from '@kalka/scene-graph/primitives'
import type { BindableValueActions, BindingTarget } from '@kalka/vue'

type PaintBinding = BindableValueActions<Color>

/** Where a paint's color binds on each selected layer. */
export function paintTargets(
  nodeIds: readonly string[],
  list: 'fills' | 'strokes',
  index: number
): BindingTarget[] {
  const path = `${list}/${index}/color` as const
  return nodeIds.map((nodeId) => ({ nodeId, path }))
}

/**
 * Writes a paint whose color may follow a variable: the variable lets go first, in the same undo
 * step. The step stays open for the next value until the binding commits or cancels it.
 *
 * Returns false, without writing, when the binding refuses the edit.
 */
export function editPaint(binding: PaintBinding, flush: () => void, write: () => void): boolean {
  flush()
  const allowed = binding.beginMutation('edit')
  if (allowed) write()
  return allowed
}
