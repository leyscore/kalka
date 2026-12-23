import { compact, uniq } from 'es-toolkit'

import type { Vector } from '@kalka/scene-graph/primitives'

import { positionsOf, readLayers, recordStates } from './history/layer-states'
import { runMovedLayout } from './moved-layout'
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

  /** Records where the run took its layers, with the groups that grew or shrank around them. */
  function recordRun(before: ReadonlyMap<string, Vector>) {
    const { graph } = ctx
    const parentIds = readLayers(graph, before.keys(), ({ parentId }) => parentId).values()
    recordStates(ctx, 'Nudge', before, positionsOf(graph, before.keys()))
    fitEnclosingGroupsWithUndo(ctx, compact([...parentIds]))
  }

  /** Ends the run now, recording it. */
  function flushNudge() {
    clearTimeout(pause)
    if (origins.size === 0) return
    const before = new Map(origins)
    origins.clear()
    ctx.undo.runBatch('Nudge', () => recordRun(before))
    ctx.requestRender()
  }

  /** Moves a layer on from where it is, which the layout of another one can have changed. */
  function moveOn(id: string, by: Vector) {
    for (const { x, y } of positionsOf(ctx.graph, [id]).values())
      ctx.graph.updateNode(id, { x: x + by.x, y: y + by.y })
    runMovedLayout(ctx, id)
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
    for (const id of ids) moveOn(id, { x: dx, y: dy })
    clearTimeout(pause)
    pause = setTimeout(flushNudge, PAUSE_MS)
    ctx.requestRender()
  }

  return { nudgeSelected, flushNudge }
}
