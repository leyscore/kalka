import { toRaw } from 'vue'

import { executeAtomicTool, isEmptyDocumentChange, type DocumentChange } from '@kalka/core/editor'
import type { FigmaAPI } from '@kalka/core/figma-api'
import type { ToolDef } from '@kalka/core/tools'

import type { EditorStore } from '@/app/editor/active-store'
import { ensureGraphFonts } from '@/app/editor/fonts'
import { documentEditLock } from '@/app/runtime/mutex'

import { touchedTopLayers } from './touched'

/** Undo steps made through the automation bridge (MCP, CLI) start with this label. */
export const AUTOMATION_UNDO_LABEL = 'Agent'

export function automationUndoLabel(operation: string): string {
  return `${AUTOMATION_UNDO_LABEL}: ${operation}`
}

export function isAutomationUndoLabel(label: string | null): boolean {
  return label?.startsWith(`${AUTOMATION_UNDO_LABEL}: `) === true
}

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

/** Commit first; asynchronous font availability is presentation work, not a transaction. */
export async function executeAtomicEditorTool(
  store: EditorStore,
  figma: FigmaAPI,
  def: ToolDef,
  args: Record<string, unknown>,
  options: Parameters<typeof executeAtomicTool>[4] = {}
): Promise<unknown> {
  const result = executeAtomicTool(store, figma, def, args, options)
  const targetId = typeof args.id === 'string' ? args.id : figma.currentPageId
  if (figma.graph.getNode(targetId)?.type === 'TEXT') {
    try {
      await ensureGraphFonts(figma.graph, [targetId], store.renderer)
      if (store.graph === figma.graph && options.isLive?.() !== false) {
        store.runLayoutForNode(targetId)
        store.requestRender()
      }
    } catch (error) {
      // The edit is already committed and undoable. Font failure must not report it as failed.
      console.warn('[Agent fonts]', error)
    }
  }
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
  onChange?: (change: DocumentChange) => void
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
        store.pushUndoStep({
          label,
          forward: () => store.restoreDocumentChange(change, 'after'),
          inverse: () => store.restoreDocumentChange(change, 'before')
        })
      }
      onChange?.(change)
    } finally {
      release()
    }
  }
}
