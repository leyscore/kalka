import type { UndoEntry } from '@kalka/scene-graph/undo'

import {
  captureDocumentChange as startDocumentChange,
  restoreDocumentChange,
  withoutLayerFields,
  type DocumentChange
} from './history/document-change'
import { createGestureCommits } from './history/gestures'
import { restorePageFromSnapshot, type PageSnapshot } from './history/snapshot'
import { snapshotSubtree } from './history/subtree'
import type { EditorContext } from './types'

/** What typing changes on a text layer: its text, its style runs, and the size it grows to. */
const TEXT_EDIT_FIELDS: ReadonlySet<PropertyKey> = new Set([
  'text',
  'styleRuns',
  'derivedTextGlyphs',
  'width',
  'height'
])

/** Going back and forth in the history, and recording edits in it. */
export function createUndoActions(ctx: EditorContext) {
  /**
   * Starts recording an edit made from a page, wherever in the document it lands; the returned
   * function ends it with what changed.
   */
  function captureDocumentChange(pageId = ctx.state.currentPageId): () => DocumentChange {
    const finish = startDocumentChange(ctx.graph, pageId)
    // A person may edit while an agent's call awaits; those edits are steps of their own.
    const following = ctx.undo.followSteps()
    const record = () => {
      const steps = following.stop()
      if (!steps?.length) return finish()
      // Their changes are taken out of the recording, so undoing it keeps them.
      ctx.undo.replaySteps(steps, 'inverse')
      try {
        return finish()
      } finally {
        ctx.undo.replaySteps(steps, 'forward')
      }
    }
    return () => {
      const change = record()
      // Text being typed is recorded as its own step when the edit ends.
      const typing = ctx.state.editingTextId
      return typing ? withoutLayerFields(change, typing, TEXT_EDIT_FIELDS) : change
    }
  }

  /** Undoes or redoes a step, then leaves a container it may have taken away. */
  const travel = (step: 'undo' | 'redo') => (validateEnteredContainer: () => void) => {
    ctx.undo[step]()
    validateEnteredContainer()
    ctx.requestRender()
  }

  return {
    ...createGestureCommits(ctx),
    undoAction: travel('undo'),
    redoAction: travel('redo'),
    snapshotPage: (pageId = ctx.state.currentPageId): PageSnapshot =>
      snapshotSubtree(ctx.graph, pageId),
    restorePageFromSnapshot: (snapshot: PageSnapshot) => restorePageFromSnapshot(ctx, snapshot),
    captureDocumentChange,
    restoreDocumentChange: (change: DocumentChange, side: 'before' | 'after') =>
      restoreDocumentChange(ctx, change, side),
    pushUndoEntry: (entry: UndoEntry) => ctx.undo.push(entry),
    /** Records an agent's edit as its own step, even while the user is in the middle of one. */
    pushUndoStep: (entry: UndoEntry) => ctx.undo.pushStep(entry)
  }
}
