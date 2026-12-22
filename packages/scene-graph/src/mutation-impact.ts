import { uniq } from 'es-toolkit'

import type { SceneGraph } from './index'

/** The layers that edits touched, and the parents that lost or gained one of them. */
export interface SceneMutationImpact {
  changedNodeIds: Set<string>
  previousParentIds: Set<string>
  currentParentIds: Set<string>
  createdNodeIds: Set<string>
  deletedNodeIds: Set<string>
}

export type MutationImpactListener = (impact: SceneMutationImpact) => void

export interface CollectedSceneMutation<T> {
  result: T
  impact: SceneMutationImpact
}

export function createSceneMutationImpact(): SceneMutationImpact {
  const none = () => new Set<string>()
  return {
    changedNodeIds: none(),
    previousParentIds: none(),
    currentParentIds: none(),
    createdNodeIds: none(),
    deletedNodeIds: none()
  }
}

/**
 * Notes in `impact` every edit of the graph that `shouldRecord` lets through, until the returned
 * function is called.
 */
export function recordSceneMutations(
  graph: SceneGraph,
  impact: SceneMutationImpact,
  shouldRecord: () => boolean = () => true
): () => void {
  /** Notes a layer that changed, and the parents it left and joined, if any. */
  const note = (id: string, left?: string | null, joined?: string | null) => {
    impact.changedNodeIds.add(id)
    if (left) impact.previousParentIds.add(left)
    if (joined) impact.currentParentIds.add(joined)
  }
  return graph.onNodeEvents({
    updated: (id) => {
      if (shouldRecord()) note(id)
    },
    created: ({ id, parentId }) => {
      if (!shouldRecord()) return
      note(id, null, parentId)
      impact.createdNodeIds.add(id)
    },
    deleted: (id, parentId) => {
      if (!shouldRecord()) return
      note(id, parentId)
      impact.deletedNodeIds.add(id)
    },
    reparented: (id, left, joined) => {
      if (shouldRecord()) note(id, left, joined)
    },
    reordered: (id, parentId, _index, left) => {
      if (shouldRecord()) note(id, left === parentId ? null : left, parentId)
    }
  })
}

/** Runs an operation and tells what it touched, whether or not it says so itself. */
export async function collectSceneMutation<T>(
  graph: SceneGraph,
  operation: () => T | Promise<T>
): Promise<CollectedSceneMutation<T>> {
  const impact = createSceneMutationImpact()
  const stop = recordSceneMutations(graph, impact)
  try {
    const result = await operation()
    return { result, impact }
  } finally {
    stop()
  }
}

/** Every layer whose layout an edit can have moved. */
export function mutationLayoutScopeIds(impact: SceneMutationImpact): string[] {
  const { changedNodeIds, previousParentIds, currentParentIds } = impact
  return uniq([...changedNodeIds, ...previousParentIds, ...currentParentIds])
}
