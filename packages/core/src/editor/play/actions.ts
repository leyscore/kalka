import { pageHasPrototype } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

import type { PlayPersona } from './persona'
import { presentationStart } from './prototype'

/**
 * A previewing canvas: its islands remount whenever the revision changes. A page with a
 * prototype is presented instead, a screen at a time from `present.startId`.
 */
export interface PlayState {
  revision: number
  present: { startId: string } | null
  /** Who the prototype is seen as; absent is as designed. */
  persona?: PlayPersona
}

export function createPlayActions(ctx: EditorContext) {
  /**
   * Preview this canvas: layers holding controls run as live components. A page with
   * interactions or flows is presented as a prototype, from `startId` or the selected screen.
   */
  function startPlay({ startId }: { startId?: string } = {}): void {
    const { state, graph } = ctx
    if (state.play) return
    const firstScreen = () =>
      pageHasPrototype(graph, state.currentPageId)
        ? presentationStart(graph, state.currentPageId, state.selectedIds)
        : null
    const first = startId ?? firstScreen()
    state.play = { revision: 0, present: first ? { startId: first } : null }
    state.hoveredNodeId = null
    ctx.requestRepaint()
  }

  /** Go back to editing; the canvas draws every layer again. */
  function stopPlay(): void {
    if (!ctx.state.play) return
    ctx.state.play = null
    ctx.requestRepaint()
  }

  function togglePlay(): void {
    if (ctx.state.play) stopPlay()
    else startPlay()
  }

  /** Put every control back as designed by running the islands afresh; a prototype restarts. */
  function resetPlay(): void {
    if (ctx.state.play)
      ctx.state.play = { ...ctx.state.play, revision: ctx.state.play.revision + 1 }
  }

  /** Present from another frame, such as another flow's start, as a fresh presentation. */
  function presentFrom(startId: string): void {
    const play = ctx.state.play
    if (!play?.present || !ctx.graph.getNode(startId)) return
    ctx.state.play = { ...play, revision: play.revision + 1, present: { startId } }
  }

  /**
   * See the prototype as someone else, such as a new user or on a phone; it starts again. A
   * canvas previewed without a prototype is presented from then on, from the selected screen or
   * the page's first, since only a presented screen can be seen as someone else.
   */
  function setPlayPersona(persona: PlayPersona): void {
    const play = ctx.state.play
    if (!play || (play.persona ?? 'default') === persona) return
    const startId =
      play.present?.startId ??
      presentationStart(ctx.graph, ctx.state.currentPageId, ctx.state.selectedIds)
    ctx.state.play = {
      ...play,
      revision: play.revision + 1,
      persona,
      present: startId ? { startId } : null
    }
  }

  // Another document's layers start from their designed state, not from the old islands'.
  ctx.onEditorEvent('graph:replaced', resetPlay)

  return { startPlay, stopPlay, togglePlay, resetPlay, presentFrom, setPlayPersona }
}
