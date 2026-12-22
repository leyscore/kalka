import type { Editor } from '@kalka/core/editor'

import { createVectorEditHandleActions } from './handle-actions'
import { createVectorEditHistoryActions } from './history'
import { createVectorEditLifecycle } from './lifecycle'
import { createVectorEditPathActions } from './path-actions'
import { createVectorEditPointActions } from './point-actions'
import type { VectorEditState } from './types'

/** Editing the points and handles of one vector layer, as its double click opens it. */
export function createVectorEditActions(editor: Editor, state: VectorEditState) {
  const { commitNodeEditChanges, ...lifecycle } = createVectorEditLifecycle(editor, state)
  return {
    ...lifecycle,
    /** Writes the open path to its layer, as one step of the document's undo. */
    commitNodeEditChanges() {
      if (state.nodeEditState) commitNodeEditChanges(state.nodeEditState)
    },
    ...createVectorEditPointActions(editor, state),
    ...createVectorEditHandleActions(editor, lifecycle.getNodeEditState),
    ...createVectorEditHistoryActions(editor, state),
    ...createVectorEditPathActions(editor, state)
  }
}
