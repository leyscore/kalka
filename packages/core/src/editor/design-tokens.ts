// Imported file by file: going through the format's index would load the exporter with the editor.
import {
  applyTokenImport,
  styleNodeProps,
  styleNodeType,
  type TokenImportResult,
  type TokenImportTarget
} from '#core/io/formats/design-tokens/apply'
import type { TokenImportPlan } from '#core/io/formats/design-tokens/plan'

import type { createNodeActions } from './nodes'
import type { createSharedStyleActions } from './shared-styles'
import type { EditorContext } from './types'
import type { createVariableActions } from './variables'

/** An import's changes made through the editor's own commands, each of which can be undone. */
function editorTarget(
  { graph }: EditorContext,
  variables: ReturnType<typeof createVariableActions>,
  nodes: ReturnType<typeof createNodeActions>,
  styles: ReturnType<typeof createSharedStyleActions>
): TokenImportTarget {
  return {
    graph,
    add: {
      collection(name) {
        const collection = graph.createCollection(name)
        variables.addCollection(collection)
        return collection
      },
      mode: variables.addMode,
      variable({ name, type }, collectionId) {
        const variable = graph.createVariable(name, type, collectionId)
        variables.addVariable(variable)
        return variable
      },
      style: (style, fields) =>
        styles.addStyleNode(styleNodeType(style), styleNodeProps(style, fields))
    },
    change: {
      modeAttribute: variables.setModeAttribute,
      mode(collectionId, modeId, { name, condition, isDefault }) {
        if (name !== undefined) variables.renameMode(collectionId, modeId, name)
        if (condition !== undefined) variables.setModeCondition(collectionId, modeId, condition)
        if (isDefault) variables.setDefaultMode(collectionId, modeId)
      },
      value: variables.updateVariableValue,
      tokenFields: variables.updateVariableToken,
      node: (id, changes) => nodes.updateNodeWithUndo(id, changes, 'Update style'),
      binding: nodes.bindVariable
    }
  }
}

export function createDesignTokenActions(
  ctx: EditorContext,
  ...commands: Parameters<typeof editorTarget> extends [unknown, ...infer Rest] ? Rest : never
) {
  /** Does what an import planned, undone together. It adds and updates, but never removes. */
  const importDesignTokens = (plan: TokenImportPlan): TokenImportResult =>
    ctx.undo.runBatch('Import design tokens', () => {
      const result = applyTokenImport(editorTarget(ctx, ...commands), plan)
      ctx.requestRender()
      return result
    })
  return { importDesignTokens }
}
