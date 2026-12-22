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
  /** Turns the canvas into this preview, or null to edit. */
  function show(play: PlayState | null) {
    ctx.state.play = play
    ctx.requestRepaint()
  }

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
    state.hoveredNodeId = null
    show({ revision: 0, present: first ? { startId: first } : null })
  }

  /** Go back to editing; the canvas draws every layer again. */
  const stopPlay = () => {
    if (ctx.state.play) show(null)
  }

  const togglePlay = () => (ctx.state.play ? stopPlay() : startPlay())

  /** Runs the islands of a preview afresh, with what `changes` about it. */
  function restart(play: PlayState, changes: Partial<PlayState> = {}) {
    ctx.state.play = { ...play, ...changes, revision: play.revision + 1 }
  }

  /** Put every control back as designed; a prototype restarts. */
  const resetPlay = () => {
    if (ctx.state.play) restart(ctx.state.play)
  }

  /** Present from another frame, such as another flow's start, as a fresh presentation. */
  function presentFrom(startId: string): void {
    const play = ctx.state.play
    if (!play?.present || !ctx.graph.getNode(startId)) return
    restart(play, { present: { startId } })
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
    restart(play, { persona, present: startId ? { startId } : null })
  }

  // Another document's layers start from their designed state, not from the old islands'.
  ctx.onEditorEvent('graph:replaced', resetPlay)

  return { startPlay, stopPlay, togglePlay, resetPlay, presentFrom, setPlayPersona }
}
