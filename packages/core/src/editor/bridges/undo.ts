import type { createSelectionActions } from '#core/editor/selection'
import type { createUndoActions } from '#core/editor/undo'

/** The undo commands; undoing can take away the container the selection is in. */
export const createUndoBridge = (
  history: ReturnType<typeof createUndoActions>,
  { validateEnteredContainer }: ReturnType<typeof createSelectionActions>
) => ({
  ...history,
  undoAction: () => history.undoAction(validateEnteredContainer),
  redoAction: () => history.redoAction(validateEnteredContainer)
})
