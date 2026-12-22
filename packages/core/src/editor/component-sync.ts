import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { computeAllLayouts } from '#core/layout'

const isComponent = ({ type }: SceneNode) => type === 'COMPONENT'
const isPage = ({ type }: SceneNode) => type === 'CANVAS'

/**
 * The components to bring instances in step with, after these ones were edited: those, and every
 * component drawn with one already there, itself or an instance of it. Each comes before the
 * components that hold it or its instances, which copy it as it has become.
 */
function componentsToSync(graph: SceneGraph, edited: Iterable<string>): string[] {
  const holdersFirst: string[] = []
  const reached = new Map<string, 'open' | 'done'>()
  const reach = (id: string) => {
    if (reached.get(id) === 'open') throw new Error('Cyclic component synchronization dependency')
    if (reached.has(id)) return
    reached.set(id, 'open')
    for (const drawn of [graph.getNode(id), ...graph.getInstances(id)]) {
      const holder = drawn?.parentId ? graph.closest(drawn.parentId, isComponent) : undefined
      if (holder) reach(holder.id)
    }
    reached.set(id, 'done')
    holdersFirst.push(id)
  }
  for (const id of edited) reach(id)
  return holdersFirst.reverse()
}

/**
 * Follows edits to components: once the edit under way is over, every instance of the components
 * it touched, directly or through another component, is brought in step, and the pages where any
 * of them is are laid out again. The other pages are left alone.
 */
export function createComponentSyncScheduler(
  getGraph: () => SceneGraph,
  requestRender: () => void,
  computeLayouts: (graph: SceneGraph, pageId?: string) => void = computeAllLayouts
) {
  const edited = new Set<string>()
  let isSyncing = false

  function sync(layerIds: string[]) {
    const graph = getGraph()
    const components = new Set(layerIds.flatMap((id) => graph.closest(id, isComponent)?.id ?? []))
    if (components.size === 0) return
    const synced = componentsToSync(graph, components)
    graph.syncInstancesTogether(synced)

    const instances = synced.flatMap((id) => [
      id,
      ...Array.from(graph.getInstances(id), (instance) => instance.id)
    ])
    const pages = new Set(
      [...layerIds, ...instances].flatMap((id) => graph.closest(id, isPage)?.id ?? [])
    )
    if (pages.size === 0) computeLayouts(graph)
    for (const pageId of pages) computeLayouts(graph, pageId)
    requestRender()
  }

  function flush() {
    const layerIds = [...edited]
    edited.clear()
    isSyncing = true
    try {
      sync(layerIds)
    } finally {
      isSyncing = false
    }
  }

  function scheduleComponentSync(nodeId: string) {
    // An imported document has its instances resolved already: they must not go back to their
    // component's values. What layout writes is a result and not an edit; it lays the instances
    // out too, and the edit that made it run has scheduled its own sync.
    const { isApplyingImportedState, isApplyingLayout } = getGraph()
    if (isSyncing || isApplyingImportedState || isApplyingLayout) return
    if (edited.size === 0) queueMicrotask(flush)
    edited.add(nodeId)
  }

  return { scheduleComponentSync }
}
