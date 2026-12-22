import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

function raise(message: string): never {
  throw new Error(message)
}

export function expectDefined<T>(value: T | null | undefined, label = 'value'): NonNullable<T> {
  return value ?? raise(`There is no ${label}`)
}

export function getNodeOrThrow(graph: SceneGraph, id: string): SceneNode {
  return expectDefined(graph.getNode(id), `node ${id}`)
}
