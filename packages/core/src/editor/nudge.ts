import type { Vector } from '@kalka/scene-graph/primitives'

import { collectNodePositions, pushPositionUndo } from './history/position'
import { fitEnclosingGroupsWithUndo } from './structure/group-bounds'
import type { EditorContext } from './types'

/** Arrow presses closer together than this are one undo step. */
const PAUSE_MS = 300

/** The arrow keys: a run of presses moves layers as it goes and is undone as a whole. */
export function createNudgeActions(ctx: EditorContext) {
  /** Where each layer of the run was before it. */
  const origins = new Map<string, Vector>()
  let pause: ReturnType<typeof setTimeout> | undefined

  /** Ends the run now, recording it. */
  function flushNudge() {
    clearTimeout(pause)
    if (origins.size === 0) return
    const before = new Map(origins)
    origins.clear()
    const after = collectNodePositions(ctx, before.keys())
    const parentIds = [...after.keys()].flatMap((id) => ctx.graph.getNode(id)?.parentId ?? [])
    // Groups and booleans fit their nudged children, in the same undo step.
    ctx.undo.runBatch('Nudge', () => {
      pushPositionUndo(ctx, 'Nudge', before, after)
      fitEnclosingGroupsWithUndo(ctx, parentIds)
    })
    ctx.requestRender()
  }

  function nudgeSelected(dx: number, dy: number) {
    const ids = [...ctx.state.selectedIds].filter((id) => {
      const node = ctx.graph.getNode(id)
      return node && !node.locked
    })
    if (ids.length === 0) return
    for (const [id, position] of collectNodePositions(ctx, ids))
      if (!origins.has(id)) origins.set(id, position)
    for (const id of ids) {
      // Read here, as laying out one layer can move the next.
      const node = ctx.graph.getNode(id)
      if (!node) continue
      ctx.graph.updateNode(id, { x: node.x + dx, y: node.y + dy })
      ctx.runLayoutForNode(id)
    }
    clearTimeout(pause)
    pause = setTimeout(flushNudge, PAUSE_MS)
    ctx.requestRender()
  }

  return { nudgeSelected, flushNudge }
}
