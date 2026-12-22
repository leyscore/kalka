import type { KeyBindingMap } from 'tinykeys'

import { editorCommandMetadata, useEditorCommands } from '@kalka/vue'

import { isEditing } from '@/app/shell/keyboard/focus'
import { createLayoutKeybindingsHandler } from '@/app/shell/keyboard/layout'

/**
 * Gives a dialog that edits the document, such as Variables, the editor's undo and redo: the
 * result is its keydown listener. A field being typed in undoes its own text instead, and the
 * menus a dialog opens stand outside it, so their keys never get here.
 */
export function useDocumentShortcuts() {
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
