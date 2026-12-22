import type { Editor } from '@kalka/core/editor'

import { commandSpecs } from '#vue/editor/commands/spec'

/** The history of its own that an app may give vector edit mode. */
interface VectorEditHistory {
  nodeEditUndo?: () => void
  nodeEditRedo?: () => void
}

/** The history the keys step through: the vector being edited while there is one. */
function activeHistory(editor: Editor & VectorEditHistory) {
  return editor.state.nodeEditState
    ? { undo: () => editor.nodeEditUndo?.(), redo: () => editor.nodeEditRedo?.() }
    : { undo: () => editor.undoAction(), redo: () => editor.redoAction() }
}

export const historyCommands = commandSpecs({
  'edit.undo': {
    label: 'undo',
    needs: 'canUndo',
    shortcut: 'MOD+Z',
    run: ({ editor }) => activeHistory(editor).undo()
  },
  'edit.redo': {
    label: 'redo',
    needs: 'canRedo',
    shortcut: 'MOD+SHIFT+Z',
    bindings: ['MOD+SHIFT+Z', 'MOD+Y'],
    run: ({ editor }) => activeHistory(editor).redo()
  }
})
