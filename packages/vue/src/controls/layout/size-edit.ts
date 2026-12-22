import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges
} from '@kalka/scene-graph/resize'

import { axisSizing, axisSizingChanges, type LayoutAxis } from '#vue/controls/layout/sizing'

type Changes = Partial<SceneNode>

/**
 * A size being typed, from its first keystroke to its last. The layers inside move and stretch by
 * their constraints, as resizing on the canvas and Figma's W and H fields do, and always from
 * where they were before the edit, so passing through a small size on the way loses nothing.
 */
export function startSizeEdit({ graph }: Pick<Editor, 'graph'>, layer: SceneNode) {
  const from = { width: layer.width, height: layer.height }
  const inside: NonNullable<ReturnType<typeof collectResizeDescendants>> =
    collectResizeDescendants(graph, layer.id) ?? new Map()

  function place(): Map<string, Changes> {
    const resized = graph.getNode(layer.id)
    if (!resized || from.width <= 0 || from.height <= 0) return new Map()
    return computeConstrainedResizeChanges(graph, layer.id, from, resized, inside)
  }

  return {
    layerId: layer.id,
    /** The layer first: those inside are placed in the size it ends up with. */
    ids: [layer.id, ...inside.keys()],
    /** What each layer becomes at this size. A side that hugs or fills turns fixed. */
    resize(current: SceneNode, axis: LayoutAxis, size: number): (id: string) => Changes {
      const own: Changes = { [axis]: size }
      if (axisSizing(graph, current, axis) !== 'FIXED')
        Object.assign(own, axisSizingChanges(graph, current, axis, 'FIXED'))
      let placed: Map<string, Changes> | undefined
      return (id) => {
        if (id === layer.id) return own
        placed ??= place()
        return placed.get(id) ?? {}
      }
    }
  }
}

export type SizeEdit = ReturnType<typeof startSizeEdit>
