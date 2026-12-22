import type { SceneGraph } from './index'
import type { GUID } from './primitives'
import type { SceneNode } from './types'

/** A line that a person dragged out of a ruler, across the layer that holds it. */
export interface CanvasGuide {
  id: string
  axis: 'x' | 'y'
  position: number
  figGuid?: GUID
}

const holdersOf = new WeakMap<SceneGraph, ReadonlySet<string>>()

/** Finds the layers that hold guides, once, then follows the graph's edits to stay right. */
function followGuideHolders(graph: SceneGraph): ReadonlySet<string> {
  const holders = new Set<string>()
  const check = (node: SceneNode | undefined) => {
    if (node?.guides.length) holders.add(node.id)
    else if (node) holders.delete(node.id)
  }
  const checkAll = () => graph.nodesSetting('guides').forEach(check)
  checkAll()
  graph.onNodeEvents({
    loaded: checkAll,
    created: check,
    updated: (id, { guides }) => {
      if (guides) check(graph.getNode(id))
    },
    deleted: (id) => holders.delete(id)
  })
  holdersOf.set(graph, holders)
  return holders
}

/**
 * The layers of a page that hold guides: the page itself, or any frame in it. The canvas asks on
 * every frame it draws and every move of the pointer, so this never walks the page.
 */
export function guideOwnersOnPage(graph: SceneGraph, pageId: string): SceneNode[] {
  const holders = holdersOf.get(graph) ?? followGuideHolders(graph)
  return Array.from(holders, (id) => graph.getNode(id))
    .filter((node) => node !== undefined)
    .filter(({ id, guides }) => {
      const page = guides.length > 0 && graph.closest(id, ({ type }) => type === 'CANVAS')
      return page && page.id === pageId
    })
}
