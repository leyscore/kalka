import type { createNodeActions } from '#core/editor/nodes'
import type { createSelectionActions } from '#core/editor/selection'
import type { createUndoActions } from '#core/editor/undo'

/** The undo commands; undoing can take away the container the selection is in. */
export function createUndoBridge(
  history: ReturnType<typeof createUndoActions>,
  { validateEnteredContainer }: ReturnType<typeof createSelectionActions>,
  { flushNudge }: ReturnType<typeof createNodeActions>
) {
  /** A run of arrow presses that still waits for more is the last step. */
  const travel = (step: 'undoAction' | 'redoAction') => () => {
    flushNudge()
    history[step](validateEnteredContainer)
  }
  return { ...history, undoAction: travel('undoAction'), redoAction: travel('redoAction') }
}
