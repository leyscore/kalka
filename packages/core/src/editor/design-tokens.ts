import { pick } from 'es-toolkit/object'

// Not the format's barrel: the editor always loads this file, and the exporter is loaded on demand.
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
    ...pick(variables, [
      'addMode',
      'renameMode',
      'setDefaultMode',
      'setModeCondition',
      'setModeAttribute'
    ]),
    setValue: variables.updateVariableValue,
    setTokenFields: variables.updateVariableToken,
    addCollection(name) {
      const collection = graph.createCollection(name)
      variables.addCollection(collection)
      return collection
    },
    addVariable({ name, type }, collectionId) {
      const variable = graph.createVariable(name, type, collectionId)
      variables.addVariable(variable)
      return variable
    },
    addStyle: (style, fields) =>
      styles.addStyleNode(styleNodeType(style), styleNodeProps(style, fields)),
    updateNode: (id, changes) => nodes.updateNodeWithUndo(id, changes, 'Update style'),
    bindVariable: nodes.bindVariable
  }
}

export function createDesignTokenActions(
  ctx: EditorContext,
  ...commands: Parameters<typeof editorTarget> extends [unknown, ...infer Rest] ? Rest : never
) {
  /** Applies an import plan as one undo step; nothing is deleted. */
  const importDesignTokens = (plan: TokenImportPlan): TokenImportResult =>
    ctx.undo.runBatch('Import design tokens', () => {
      const result = applyTokenImport(editorTarget(ctx, ...commands), plan)
      ctx.requestRender()
      return result
    })
  return { importDesignTokens }
}
