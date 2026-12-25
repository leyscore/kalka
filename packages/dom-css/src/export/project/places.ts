import type { ProjectNode } from './types'
import type { Unified } from './unify'

/** Where a node is: the list that holds it. */
export interface Place {
  list: ProjectNode[]
  node: ProjectNode
}

/** Puts a component where each of its samples was, with what that one gives it. */
export function replacePlaces(
  places: readonly Place[],
  component: string,
  { uses }: Pick<Unified, 'uses'>
): void {
  for (const [at, { list, node }] of places.entries())
    list[list.indexOf(node)] = { type: 'use', component, ...uses[at] }
}
