import { uniq } from 'es-toolkit'

import type { Vector } from '@kalka/scene-graph/primitives'

import { positionsOf, recordStates } from './history/layer-states'
import { movingLayer } from './page-elements/containers'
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
    const after = positionsOf(ctx.graph, before.keys())
    const parentIds = [...after.keys()].flatMap((id) => ctx.graph.getNode(id)?.parentId ?? [])
    // A group is as large as its layers, so it follows them, and undo takes both back.
    ctx.undo.runBatch('Nudge', () => {
      recordStates(ctx, 'Nudge', before, after)
      fitEnclosingGroupsWithUndo(ctx, parentIds)
    })
    ctx.requestRender()
  }

  function nudgeSelected(dx: number, dy: number) {
    const selected = Array.from(ctx.state.selectedIds, (id) => movingLayer(ctx.graph, id))
    const ids = uniq(selected).filter((id) => {
      const node = ctx.graph.getNode(id)
      return node && !node.locked
    })
    if (ids.length === 0) return
    for (const [id, position] of positionsOf(ctx.graph, ids))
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
