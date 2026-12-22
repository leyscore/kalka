import type { Emitter } from 'nanoevents'

import { HANDLED_EVENTS, type HandlerName } from './model/events'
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
  const { created, loaded = created && createdOneByOne(graph, created) } = handlers
  const heard: SceneGraphEventHandlers = { ...handlers, loaded }
  const stops: Array<() => void> = []
  function listen<Name extends HandlerName>(name: Name): void {
    const handler = heard[name]
    if (handler) stops.push(emitter.on(HANDLED_EVENTS[name], handler))
  }
  for (const name of Object.keys(HANDLED_EVENTS) as HandlerName[]) listen(name)
  return () => {
    for (const stop of stops) stop()
  }
}
