import { toRaw } from 'vue'

import { executeAtomicTool, isEmptyDocumentChange, type DocumentChange } from '@kalka/core/editor'
import type { FigmaAPI } from '@kalka/core/figma-api'

import type { EditorStore } from '@/app/editor/active-store'
import { ensureGraphFonts } from '@/app/editor/fonts'
import { documentEditLock } from '@/app/runtime/mutex'

import { touchedTopLayers } from './touched'

/** What the undo steps of MCP and CLI calls are called, before what each did. */
export const AUTOMATION_UNDO_LABEL = 'Agent'

export const automationUndoLabel = (operation: string) => `${AUTOMATION_UNDO_LABEL}: ${operation}`

/** Whether an undo step is a client's, so that a client may undo it. */
export const isAutomationUndoLabel = (label: string | null): boolean =>
  !!label?.startsWith(automationUndoLabel(''))

/** Settle fonts before layout for the artboards written by a chat, MCP or CLI call. */
export async function runAgentMutation<T>(
  store: EditorStore,
  pageId: string,
  operation: () => T | Promise<T>
): Promise<T> {
  const graph = store.graph
  const touched = touchedTopLayers(graph)
  try {
    return await store.runMutationWithLayout(operation, pageId, async () => {
      const ids = touched.stop()
      // Changing a variable can affect the entire page without touching a layer.
      const written = ids.length > 0 ? ids : (graph.getNode(pageId)?.childIds ?? [])
      if (written.length > 0) await ensureGraphFonts(graph, written, store.renderer)
    })
  } finally {
    touched.dispose()
  }
}

/**
 * Lays the text layer a tool changed out again once its fonts are there. The edit is made and can
 * be undone by then, so fonts that do not come must not make it look failed.
 */
async function settleText(
  store: EditorStore,
  { graph }: FigmaAPI,
  id: string,
  isLive: () => boolean
): Promise<void> {
  if (graph.getNode(id)?.type !== 'TEXT') return
  try {
    await ensureGraphFonts(graph, [id], store.renderer)
    if (store.graph !== graph || !isLive()) return
    store.runLayoutForNode(id)
    store.requestRender()
  } catch (error) {
    console.warn('[Agent fonts]', error)
  }
}

/** What `executeAtomicTool` takes after the editor. */
type AtomicToolCall =
  Parameters<typeof executeAtomicTool> extends [unknown, ...infer Call] ? Call : never

/** Runs an editing tool whole or not at all, then waits for the fonts of the text it changed. */
export async function executeAtomicEditorTool(
  store: EditorStore,
  ...[figma, def, args, options = {}]: AtomicToolCall
): Promise<unknown> {
  const { isLive = () => true } = options
  const result = executeAtomicTool(store, figma, def, args, options)
  await settleText(
    store,
    figma,
    typeof args.id === 'string' ? args.id : figma.currentPageId,
    isLive
  )
  return result
}

/**
 * Run a structural edit as one undo step by recording what it changes in the document, as the
 * AI chat does, so `undo` reverts what an automation client created, moved, or deleted on any
 * page, and the variables it changed.
 */
export async function executeWithDocumentUndo<T>(
  store: EditorStore,
  pageId: string,
  label: string,
  run: () => Promise<T>,
  /** Told what the edit changed, also when it failed, as soon as it is recorded. */
  onChange?: (change: DocumentChange) => void,
  /** Undo and redo leave these selected, as for an edit made in the panel, rather than nothing. */
  selected?: ReadonlySet<string>
): Promise<T> {
  // One recorded change at a time per document, so two agents' steps never hold each other's edits.
  const release = await documentEditLock(toRaw(store))()
  const finishChange = store.captureDocumentChange(pageId)
  try {
    return await run()
  } finally {
    try {
      const change = finishChange()
      // Read-only scripts and no-op edits must not leave empty steps in the user's history.
      if (!isEmptyDocumentChange(change)) {
        const restore = (side: 'before' | 'after') => {
          store.restoreDocumentChange(change, side)
          if (selected) store.select([...selected])
        }
        store.pushUndoStep({
          label,
          forward: () => restore('after'),
          inverse: () => restore('before')
        })
      }
      onChange?.(change)
    } finally {
      release()
    }
  }
}
