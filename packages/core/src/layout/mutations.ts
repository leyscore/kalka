import {
  collectSceneMutation,
  mutationLayoutScopeIds,
  type SceneGraph,
  type SceneMutationImpact,
  type SceneNode
} from '@kalka/scene-graph'

import { computeAllLayouts, computeLayout } from '#core/layout'

/** The layers a layer is in, from its parent up to the document. */
function* containersOf(graph: SceneGraph, { parentId }: SceneNode): Generator<SceneNode> {
  for (let id = parentId; id;) {
    const container = graph.getNode(id)
    if (!container) return
    yield container
    id = container.parentId
  }
}

/** The changed layers that no other changed layer contains: laying these out covers the rest. */
function outermostChanged(graph: SceneGraph, impact: SceneMutationImpact): string[] {
  const changed = new Map<string, SceneNode>()
  for (const id of mutationLayoutScopeIds(impact)) {
    const node = graph.getNode(id)
    if (node) changed.set(id, node)
  }
  for (const [id, node] of changed) {
    for (const container of containersOf(graph, node)) {
      if (!changed.has(container.id)) continue
      changed.delete(id)
      break
    }
  }
  return [...changed.keys()]
}

/** Lays out what changes in the document `getGraph` returns, which can be replaced. */
export function createLayoutRunner(getGraph: () => SceneGraph) {
  /** Lays out everything in a layer, then each auto layout around it for its new size. */
  const runLayoutForNode = (id: string): void => {
    const graph = getGraph()
    const node = graph.getNode(id)
    if (!node) return
    computeAllLayouts(graph, id)
    for (const container of containersOf(graph, node)) {
      if (container.layoutMode !== 'NONE') computeLayout(graph, container.id)
    }
  }

  /** Lays out what an edit touched; returns whether there was anything to lay out. */
  const runLayoutForImpact = (impact: SceneMutationImpact): boolean => {
    const outermost = outermostChanged(getGraph(), impact)
    for (const id of outermost) runLayoutForNode(id)
    return outermost.length > 0
  }

  /**
   * Makes an edit and lays out what it touched, or `fallbackId` when it touched nothing.
   * `beforeLayout` can load what the layout needs of the edit's result, such as fonts.
   */
  const runMutationWithLayout = async <T>(
    edit: () => T | Promise<T>,
    fallbackId?: string,
    beforeLayout?: (result: T) => Promise<void> | void
  ): Promise<T> => {
    const graph = getGraph()
    const { result, impact } = await collectSceneMutation(graph, edit)
    if (beforeLayout) await beforeLayout(result)
    const isLaidOut = runLayoutForImpact(impact)
    if (fallbackId && !isLaidOut) computeAllLayouts(graph, fallbackId)
    return result
  }

  return { runLayoutForNode, runLayoutForImpact, runMutationWithLayout }
}
