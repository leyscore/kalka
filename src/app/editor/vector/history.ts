import type { Editor } from '@kalka/core/editor'
import { cloneVectorNetwork, vectorNetworksEqual, type VectorNetwork } from '@kalka/scene-graph'

import { rememberShape, selectPoints, showNetwork } from './session'
import type { NodeEditState, VectorEditState } from './types'

/** Forgets what redo would show once the path has changed since the last undo or redo. */
function dropStaleRedo(session: NodeEditState, shape: VectorNetwork) {
  const { futureBaseline, future } = session
  if (!futureBaseline || future.length === 0 || vectorNetworksEqual(futureBaseline, shape)) return
  session.future = []
  session.futureBaseline = null
}

/** Undo and redo within the open path, apart from the document's own. */
export function createVectorEditHistoryActions(editor: Editor, state: VectorEditState) {
  /** Shows the shape `take` finds, and keeps the current one on the opposite stack. */
  function travel(
    keepOn: 'history' | 'future',
    take: (session: NodeEditState, shape: VectorNetwork) => VectorNetwork | undefined
  ) {
    const session = state.nodeEditState
    if (!session) return
    const shape = cloneVectorNetwork(session)
    dropStaleRedo(session, shape)
    const target = take(session, shape)
    if (!target) return
    session[keepOn].push(shape)
    showNetwork(session, target)
    session.futureBaseline = target
    // The points and handles of the other shape may not exist in this one.
    selectPoints(session)
    session.hoveredHandleInfo = null
    editor.requestRender()
  }

  return {
    nodeEditPushHistory() {
      if (state.nodeEditState) rememberShape(state.nodeEditState)
    },
    nodeEditUndo() {
      travel('future', ({ history }, shape) => {
        // A press that moved nothing left the same shape behind.
        let last = history.pop()
        while (last && vectorNetworksEqual(last, shape)) last = history.pop()
        return last
      })
    },
    nodeEditRedo() {
      travel('history', ({ future }) => future.pop())
    },
    /** Puts back the shape from before the drag in progress, which leaves no undo step. */
    nodeEditCancelDrag() {
      const session = state.nodeEditState
      const before = session?.history.pop()
      if (!session || !before) return
      showNetwork(session, before)
      editor.requestRender()
    }
  }
}
