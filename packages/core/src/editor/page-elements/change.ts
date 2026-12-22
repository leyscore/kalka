import type { HTMLSource } from '@kalka/engine'
import { editWritten, type SceneNode } from '@kalka/scene-graph'

import { isEmptyDocumentChange } from '#core/editor/history/document-change'
import type { EditorContext } from '#core/editor/types'
import type { createUndoActions } from '#core/editor/undo'

type UndoActions = Pick<
  ReturnType<typeof createUndoActions>,
  'captureDocumentChange' | 'restoreDocumentChange' | 'pushUndoStep'
>

/** Reads what a browser makes of new code into the layers of an artboard. */
async function readLayers(ctx: EditorContext, artboard: SceneNode, written: SceneNode['written']) {
  const { readAgain } = await import('#core/tools/html/reading')
  return written ? readAgain(ctx.graph, artboard, written) : null
}

/**
 * Changes a page's code and then its layers, for changes no layer can say first, such as a new
 * row: the browser reads the new code, and layers whose elements are still there stay the same
 * ones. Changes made in quick succession wait for each other, each one undo step.
 */
export function createPageChanges(ctx: EditorContext, undo: UndoActions) {
  let last: Promise<unknown> = Promise.resolve()

  async function run(
    artboardId: string,
    label: string,
    change: (source: HTMLSource) => void
  ): Promise<boolean> {
    const { graph } = ctx
    const artboard = graph.getNode(artboardId)
    if (!artboard?.written) return false
    const written = editWritten(artboard.written, change)
    if (written === artboard.written) return false
    const finish = undo.captureDocumentChange()
    const made = await ctx.runMutationWithLayout(
      () => readLayers(ctx, artboard, written),
      artboardId
    )
    const edit = finish()
    if (ctx.graph !== graph) return false
    // Someone edited the page while the browser read it: this goes in after what they did.
    if (made === 'outdated') return run(artboardId, label, change)
    if (!made || isEmptyDocumentChange(edit)) return false
    undo.pushUndoStep({
      label,
      forward: () => undo.restoreDocumentChange(edit, 'after'),
      inverse: () => undo.restoreDocumentChange(edit, 'before')
    })
    const kept = [...ctx.state.selectedIds].filter((id) => graph.getNode(id))
    if (kept.length < ctx.state.selectedIds.size) ctx.setSelectedIds(new Set(kept))
    ctx.requestRender()
    return true
  }

  /** Returns whether the page took the change. */
  return function changePage(...change: Parameters<typeof run>): Promise<boolean> {
    const done = last.then(() => run(...change))
    last = done.catch(() => undefined)
    return done
  }
}
