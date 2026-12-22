import type { VariableType } from '@kalka/scene-graph'

import type { EditorContext } from './types'
import { createVariableCollectionActions } from './variables/collections'
import { createVariableEdits } from './variables/edit'
import { createVariableModeActions } from './variables/modes'
import { createVariableValueActions } from './variables/values'

export type { VariableTokenFields } from './variables/values'

/** The document's variables: reading them, and every edit to them as one undo step. */
export function createVariableActions(ctx: EditorContext) {
  const edits = createVariableEdits(ctx)
  return {
    getVariable: (id: string) => ctx.graph.variables.get(id),
    getVariableCount: () => ctx.graph.variables.size,
    getVariablesByType: (type: VariableType) => ctx.graph.getVariablesByType(type),
    getVariablesForCollection: (id: string) => ctx.graph.getVariablesForCollection(id),
    resolveColorVariable: (id: string) => ctx.graph.resolveColorVariable(id),
    resolveNumberVariable: (id: string) => ctx.graph.resolveNumberVariable(id),
    getCollection: (id: string) => ctx.graph.variableCollections.get(id),
    getCollections: () => [...ctx.graph.variableCollections.values()],
    getCollectionCount: () => ctx.graph.variableCollections.size,
    refreshVariables: edits.refreshVariables,
    ...createVariableCollectionActions(ctx, edits),
    ...createVariableModeActions(ctx, edits),
    ...createVariableValueActions(ctx, edits)
  }
}
