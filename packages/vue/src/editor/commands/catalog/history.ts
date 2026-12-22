import type { Editor } from '@kalka/core/editor'

import type { CommandContext, CommandDefinition } from '#vue/editor/commands/types'

/** An editor that edits vector paths keeps a history of its own while a path is open. */
type PathHistory = Partial<Record<'nodeEditUndo' | 'nodeEditRedo', () => void>>

/** Steps the open path's history when there is one, the document's otherwise. */
function step(path: keyof PathHistory, document: 'undoAction' | 'redoAction') {
  return ({ editor }: CommandContext) => {
    const history: Editor & PathHistory = editor
    if (editor.state.nodeEditState) history[path]?.()
    else editor[document]()
  }
}

export const HISTORY_COMMANDS = {
  'edit.undo': {
    name: 'undo',
    shortcut: 'MOD+Z',
    keybinding: '$mod+KeyZ',
    when: 'canUndo',
    run: step('nodeEditUndo', 'undoAction')
  },
  'edit.redo': {
    name: 'redo',
    shortcut: 'MOD+SHIFT+Z',
    keybinding: ['$mod+Shift+KeyZ', '$mod+KeyY'],
    when: 'canRedo',
    run: step('nodeEditRedo', 'redoAction')
  }
} satisfies Record<string, CommandDefinition>
