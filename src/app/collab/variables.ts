import type * as Y from 'yjs'

import { bindVariableSync as bindRecords, type YRecords } from '@kalka/core/collab'

import type { EditorStore } from '@/app/editor/active-store'

export type { YRecords }

/**
 * The editor's variables kept in step with the room's: its edits go out after every change to
 * the history, and the layers bound to variables a peer changed are laid out again.
 */
export function bindVariableSync({
  store,
  ydoc,
  yvariables,
  ycollections
}: {
  store: EditorStore
  ydoc: Y.Doc
  yvariables: YRecords
  ycollections: YRecords
}) {
  const sync = bindRecords({
    getGraph: () => store.graph,
    ydoc,
    yvariables,
    ycollections,
    onReceived: (variables) => store.refreshVariables({ variables })
  })
  const stopHistory = store.onEditorEvent('history:changed', sync.send)
  return {
    share: sync.share,
    send: sync.send,
    dispose() {
      stopHistory()
      sync.dispose()
    }
  }
}
