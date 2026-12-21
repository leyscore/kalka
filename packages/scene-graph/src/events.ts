import type { Emitter } from 'nanoevents'

import type { SceneGraphEventHandlers, SceneGraphEvents, SceneNode } from './types'

interface NodeSource {
  getNode(id: string): SceneNode | undefined
}

/** Calls `created` for each layer of `ids`, for listeners that do not take them together. */
export function createdOneByOne(
  graph: NodeSource,
  created: (node: SceneNode) => void
): (ids: readonly string[]) => void {
  return (ids) => {
    for (const id of ids) {
      const node = graph.getNode(id)
      if (node) created(node)
    }
  }
}

export function bindNodeEvents(
  graph: NodeSource,
  emitter: Emitter<SceneGraphEvents>,
  handlers: SceneGraphEventHandlers
): () => void {
  const loaded = handlers.loaded ?? (handlers.created && createdOneByOne(graph, handlers.created))
  const unbinds = [
    handlers.created ? emitter.on('node:created', handlers.created) : null,
    loaded ? emitter.on('nodes:loaded', loaded) : null,
    handlers.updated ? emitter.on('node:updated', handlers.updated) : null,
    handlers.previewUpdated ? emitter.on('node:previewUpdated', handlers.previewUpdated) : null,
    handlers.styleGaveWay ? emitter.on('node:styleGaveWay', handlers.styleGaveWay) : null,
    handlers.deleted ? emitter.on('node:deleted', handlers.deleted) : null,
    handlers.reparented ? emitter.on('node:reparented', handlers.reparented) : null,
    handlers.reordered ? emitter.on('node:reordered', handlers.reordered) : null,
    handlers.fontsChanged ? emitter.on('fonts:changed', handlers.fontsChanged) : null
  ].filter((unbind): unbind is () => void => !!unbind)

  return () => {
    for (const unbind of unbinds) unbind()
  }
}
