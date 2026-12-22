import type { Editor } from '@kalka/core/editor'

import { nameInGroup } from '@/app/editor/tokens/groups'
import { reorderedVariableIds } from '@/app/editor/tokens/list'
import { aliasTarget } from '@/app/editor/tokens/values'

/** The edits of the token list that the editor has no command for, each a single undo step. */
export function useTokenEdits(editor: Editor, copyName: (name: string) => string) {
  const { undo } = editor

  return {
    /** Puts a copy after each token and returns the copies' ids. */
    duplicate(ids: readonly string[]): string[] {
      return undo.runBatch('Duplicate variables', () =>
        ids.flatMap((id) => {
          const original = editor.getVariable(id)
          return (original && editor.duplicateVariable(id, copyName(original.name))) ?? []
        })
      )
    },

    moveToGroup(ids: readonly string[], group: string) {
      undo.runBatch('Move variables to group', () => {
        for (const id of ids) {
          const before = editor.getVariable(id)?.name ?? ''
          const after = nameInGroup(before, group)
          if (before && after !== before) editor.renameVariable(id, after)
        }
      })
    },

    remove(ids: readonly string[]) {
      undo.runBatch('Delete variables', () => ids.forEach((id) => editor.removeVariable(id)))
    },

    /** Drops a token at `index` among the `visible` rows. */
    reorder(collectionId: string, movedId: string, index: number, visible: readonly string[]) {
      const order = editor.getCollection(collectionId)?.variableIds ?? []
      const next = reorderedVariableIds(order, visible, movedId, index)
      editor.setVariableOrder(collectionId, next)
    },

    /** Gives a mode the value its alias had there, so nothing drawn with it changes. */
    detach(id: string, modeId: string) {
      const target = aliasTarget(editor.getVariable(id)?.valuesByMode[modeId])
      const shown = target && editor.graph.resolveVariable(target, modeId)
      if (shown !== undefined) editor.updateVariableValue(id, modeId, structuredClone(shown))
    }
  }
}
