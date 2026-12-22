import { loadRemoteFiles } from '@kalka/core/tools'

import { executeWithDocumentUndo, runAgentMutation } from '@/app/automation/execution/editor'
import type { EditorStore } from '@/app/editor/active-store'

import './read'

/** Brings in the files an artboard's page still takes from other sites, as one undo step. */
export function bringPageFiles(store: EditorStore, artboardId: string): Promise<void> {
  const pageId = store.state.currentPageId
  const selected = new Set(store.state.selectedIds)
  const run = () =>
    runAgentMutation(store, pageId, () => loadRemoteFiles(store.graph, artboardId))
  return executeWithDocumentUndo(store, pageId, 'Load files', run, undefined, selected)
}
