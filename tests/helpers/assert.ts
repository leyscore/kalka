import type { SceneGraph, SceneNode } from '@kalka/core'

/** `value`, once it is known to be there; otherwise the test stops and says that `label` is not. */
export function expectDefined<T>(value: T, label = 'value'): NonNullable<T> {
  if (value !== null && value !== undefined) return value
  throw new Error(`There is no ${label}`)
}

export const getNodeOrThrow = (graph: SceneGraph, id: string): SceneNode =>
  expectDefined(graph.getNode(id), `layer ${id}`)
