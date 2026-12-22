import type { Vector } from '@kalka/scene-graph/primitives'

import type { EditorContext } from '#core/editor/types'

/** The canvas point in the middle of the view, where layers placed without the pointer go. */
export function viewCenter(ctx: EditorContext): Vector {
  const { width, height } = ctx.getViewportSize()
  const { panX, panY, zoom } = ctx.state
  return { x: (width / 2 - panX) / zoom, y: (height / 2 - panY) / zoom }
}
