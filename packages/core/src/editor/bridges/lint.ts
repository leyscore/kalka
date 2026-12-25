import { replaceWithInstance } from '#core/design-system/components'
import type { createClipboardActions } from '#core/editor/clipboard'
import { captureDocumentChange, pushDocumentChange } from '#core/editor/history/document-change'
import type { createNodeActions } from '#core/editor/nodes'
import type { createStructureActions } from '#core/editor/structure'
import type { EditorContext } from '#core/editor/types'
import {
  applyLintFixes as applyFixes,
  reorderChildren,
  type LintFixRequest
} from '#core/lint/fixes'

/** The editor's commands that fixes are made of. */
type FixCommands = Pick<
  ReturnType<typeof createNodeActions> &
    ReturnType<typeof createStructureActions> &
    ReturnType<typeof createClipboardActions>,
  'updateNodeWithUndo' | 'bindVariable' | 'convertLayerType' | 'deleteNodes'
>

export function createLintFixBridge(ctx: EditorContext, commands: FixCommands) {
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

  /** Puts what a layer holds in another order, as a step of the fix. */
  function reorder(layerId: string, childIds: readonly string[]): void {
    const selection = new Set(ctx.state.selectedIds)
    const finish = captureDocumentChange(ctx.graph, ctx.state.currentPageId)
    reorderChildren(ctx.graph, layerId, childIds)
    pushDocumentChange(ctx, 'Reading order', finish(), selection, selection)
  }

  const { updateNodeWithUndo, bindVariable, convertLayerType, deleteNodes } = commands
  const fixer: Omit<Parameters<typeof applyFixes>[0], 'graph'> = {
    bindVariable,
    deleteNodes,
    updateNode: (id, changes) => updateNodeWithUndo(id, changes, 'Fix design issue'),
    convertToFrame: (id) => convertLayerType(id, 'FRAME'),
    replaceWithInstance: useComponent,
    reorder
  }

  return {
    /** Makes the fixes whose layers still need them, undone together, and counts them. */
    applyLintFixes: (requests: readonly LintFixRequest[]): number =>
      ctx.undo.runBatch('Fix design issues', () =>
        applyFixes({ ...fixer, graph: ctx.graph }, requests)
      )
  }
}
