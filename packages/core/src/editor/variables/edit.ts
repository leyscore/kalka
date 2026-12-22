import type { BindingScope, Variable, VariableCollection } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'
import { loadBoundFontFamilies } from '#core/editor/variable-fonts'
import { reconcileVariableLayouts } from '#core/layout/variables'

/** One undoable change to the document's variables. */
interface VariableEdit {
  label: string
  apply: () => void
  revert: () => void
  /**
   * The variables whose values it changes, for the layers bound to them to follow. An edit that
   * changes no value, such as a new name, leaves this out: the canvas draws the same.
   */
  reach?: () => BindingScope
  /** Edits in a row that share a key undo together. */
  coalesceKey?: string
}

export type VariableEdits = ReturnType<typeof createVariableEdits>

/** How every variable command changes the document. */
export function createVariableEdits(ctx: EditorContext) {
  /**
   * Resolves again the layers bound to the variables in scope, or to variables aliasing them.
   * Records written into the graph without an editor action, such as a collaborator's, take
   * effect through it.
   */
  function refreshVariables(scope: BindingScope) {
    loadBoundFontFamilies(ctx, reconcileVariableLayouts(ctx.graph, scope))
    ctx.requestRender()
  }

  function edit({ label, apply, revert, reach, coalesceKey }: VariableEdit) {
    const settled = (change: () => void) => () => {
      change()
      if (reach) refreshVariables(reach())
      else ctx.requestRefresh()
    }
    ctx.undo.execute({ label, forward: settled(apply), inverse: settled(revert), coalesceKey })
  }

  // Undo and redo look records up each time: undoing a removal puts a copy in the record's place.
  function changeVariable(id: string, change: (variable: Variable) => void) {
    const variable = ctx.graph.variables.get(id)
    if (variable) change(variable)
  }

  function changeCollection(id: string, change: (collection: VariableCollection) => void) {
    const collection = ctx.graph.variableCollections.get(id)
    if (collection) change(collection)
  }

  return { refreshVariables, edit, changeVariable, changeCollection }
}
