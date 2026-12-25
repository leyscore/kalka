import {
  imageDescription,
  imageDescriptionChange,
  pageDetailsChange,
  saysTheSame,
  pageDetails,
  siteDetails,
  siteDetailsChange,
  type PageDetails,
  type SceneNode,
  type SiteDetails
} from '@kalka/scene-graph'

import type { EditorContext } from './types'

/**
 * What the design says of itself beyond what it draws: descriptions of images, and what search
 * results, shared links and the browser's tab show of its pages. Each change is one undo step.
 */
export function createLaunchActions(
  ctx: EditorContext,
  updateNodeWithUndo: (id: string, changes: Partial<SceneNode>, label: string) => void
) {
  /** Writes on a layer that draws nothing of it, so no layout runs. */
  function write(id: string, after: Pick<SceneNode, 'pluginData'>, label: string) {
    const node = ctx.graph.getNode(id)
    if (!node) return
    const before = { pluginData: node.pluginData }
    const apply = (changes: typeof before) => () => {
      ctx.graph.updateNode(id, changes)
      ctx.requestRefresh()
    }
    ctx.undo.execute({ label, forward: apply(after), inverse: apply(before) })
  }

  return {
    /** Says what an image shows; empty for one that only decorates, undefined for not said. */
    setImageDescription(id: string, description: string | undefined): void {
      const layer = ctx.graph.getNode(id)
      if (!layer) return
      const change = imageDescriptionChange(layer, description)
      const said = imageDescription({ ...layer, ...change })
      if (said !== imageDescription(layer)) updateNodeWithUndo(id, change, 'Describe image')
    },

    setPageDetails(screenId: string, changes: PageDetails): void {
      const screen = ctx.graph.getNode(screenId)
      if (!screen) return
      const before = pageDetails(screen)
      if (!saysTheSame(before, { ...before, ...changes }))
        write(screenId, pageDetailsChange(screen, changes), 'Page details')
    },

    setSiteDetails(changes: SiteDetails): void {
      const { graph } = ctx
      const before = siteDetails(graph)
      if (!saysTheSame(before, { ...before, ...changes }))
        write(graph.rootId, siteDetailsChange(graph, changes), 'Site details')
    }
  }
}
