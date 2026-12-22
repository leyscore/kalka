import type { KeyBindingMap } from 'tinykeys'

import { editorCommandMetadata, useEditorCommands } from '@kalka/vue'

import { isEditing } from '@/app/shell/keyboard/focus'
import { createLayoutKeybindingsHandler } from '@/app/shell/keyboard/layout'

/**
 * A keydown listener for a dialog that edits the document, such as the variables dialog: undo
 * and redo run on the editor's history, as on the canvas. Only keys pressed inside the dialog
 * reach it, so a menu or picker it opens, which portals elsewhere, holds them back, and a text
 * field keeps its own undo.
 */
export function useDocumentShortcuts(): (event: KeyboardEvent) => void {
  const { runCommand } = useEditorCommands()
  const history: KeyBindingMap = {}
  for (const id of ['edit.undo', 'edit.redo'] as const) {
    for (const keys of [editorCommandMetadata(id).keybinding ?? []].flat()) {
      history[keys] = (event) => {
        if (isEditing(event)) return
        runCommand(id)
        event.preventDefault()
      }
    }
  }
  return createLayoutKeybindingsHandler(history)
}
