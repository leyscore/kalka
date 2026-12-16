import { replaceWithInstance } from '#core/design-system/components'
import type { createClipboardActions } from '#core/editor/clipboard'
import { captureDocumentChange, pushDocumentChange } from '#core/editor/history/document-change'
import type { createNodeActions } from '#core/editor/nodes'
import type { createStructureActions } from '#core/editor/structure'
import type { EditorContext } from '#core/editor/types'
import { applyLintFixes as applyFixes, type LintFixRequest } from '#core/lint/fixes'

type NodeActions = ReturnType<typeof createNodeActions>
type StructureActions = ReturnType<typeof createStructureActions>
type ClipboardActions = ReturnType<typeof createClipboardActions>

export function createLintFixBridge(
  ctx: EditorContext,
  nodes: NodeActions,
  structure: StructureActions,
  clipboard: ClipboardActions
) {
  /** Puts an instance where a copy of a component's element is, as a step of the fix. */
  function useComponent(nodeId: string, componentId: string): boolean {
    const selection = new Set(ctx.state.selectedIds)
    const finish = captureDocumentChange(ctx.graph, ctx.state.currentPageId)
    const instance = replaceWithInstance(ctx.graph, nodeId, componentId)
    const change = finish()
    if (!instance) return false
    const after = new Set([...selection].map((id) => (id === nodeId ? instance.id : id)))
    ctx.setSelectedIds(after)
    pushDocumentChange(ctx, 'Use component', change, selection, after)
    return true
  }

  /** Applies lint fixes that still hold as one undo step; returns how many applied. */
  function applyLintFixes(requests: readonly LintFixRequest[]): number {
    return ctx.undo.runBatch('Fix design issues', () =>
      applyFixes(
        {
          graph: ctx.graph,
          updateNode: (id, changes) => nodes.updateNodeWithUndo(id, changes, 'Fix design issue'),
          bindVariable: nodes.bindVariable,
          convertToFrame: (id) => structure.convertLayerType(id, 'FRAME'),
          deleteNodes: (ids) => clipboard.deleteNodes(ids),
          replaceWithInstance: useComponent
        },
        requests
      )
    )
  }

  return { applyLintFixes }
}
