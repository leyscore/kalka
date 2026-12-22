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
  const stops: Array<() => void> = []
  function listen<Name extends keyof SceneGraphEvents>(
    name: Name,
    handler: SceneGraphEvents[Name] | undefined
  ): void {
    if (handler) stops.push(emitter.on(name, handler))
  }

  const { created, loaded = created && createdOneByOne(graph, created) } = handlers
  listen('node:created', created)
  listen('nodes:loaded', loaded)
  listen('node:updated', handlers.updated)
  listen('node:previewUpdated', handlers.previewUpdated)
  listen('node:styleGaveWay', handlers.styleGaveWay)
  listen('node:deleted', handlers.deleted)
  listen('node:reparented', handlers.reparented)
  listen('node:reordered', handlers.reordered)
  listen('fonts:changed', handlers.fontsChanged)
  return () => {
    for (const stop of stops) stop()
  }
}
