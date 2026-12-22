import { omitBy } from 'es-toolkit/object'

import type { SceneNode } from './types'

/**
 * Unbinds the paints of a list that is gone or got shorter, on `node` and in the `changes` that
 * will tell of it. A binding is named after its paint, as `fills/0/color` is.
 */
export function removeStaleBindings(
  node: SceneNode,
  field: 'fills' | 'strokes',
  changes: Partial<SceneNode>
): void {
  const { boundVariables } = node
  const isStale = (_variableId: string, path: string) => {
    const [list, index] = path.split('/')
    return list === field && !(Number.parseInt(index, 10) in node[field])
  }
  const kept = omitBy(boundVariables, isStale)
  if (Object.keys(kept).length === Object.keys(boundVariables).length) return
  node.boundVariables = kept as SceneNode['boundVariables']
  changes.boundVariables = { ...node.boundVariables }
}
