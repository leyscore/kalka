import { readIcon } from '@kalka/scene-graph'

import type { CommandDefinition } from '#vue/editor/commands/types'

/** Figma's component and instance commands, and Kalka's icons detached the same way. */
export const COMPONENT_COMMANDS = {
  'selection.createComponent': {
    name: 'createComponent',
    shortcut: 'MOD+ALT+K',
    keybinding: '$mod+Alt+KeyK',
    contextTestId: 'context-create-component',
    when: 'canCreateComponent',
    run: ({ editor }) => editor.createComponentFromSelection()
  },
  'selection.createMultipleComponents': {
    name: 'createMultipleComponents',
    when: 'canCreateMultipleComponents',
    run: ({ editor }) => editor.createMultipleComponents()
  },
  'selection.createComponentSet': {
    name: 'createComponentSet',
    shortcut: 'MOD+SHIFT+K',
    keybinding: '$mod+Shift+KeyK',
    when: 'canCreateComponentSet',
    run: ({ editor }) => editor.createComponentSetFromComponents()
  },
  'selection.createInstance': {
    name: 'createInstance',
    when: 'canCreateInstance',
    run: ({ editor, selection }) => {
      const main = selection.selectedNode.value
      if (main?.type === 'COMPONENT') editor.createInstanceFromComponent(main.id)
    }
  },
  'selection.createSlot': {
    name: 'createSlot',
    contextTestId: 'context-create-slot',
    when: 'canCreateSlot',
    run: ({ editor }) => editor.createSlot()
  },
  'selection.goToMainComponent': {
    name: 'goToMainComponent',
    when: 'canGoToMainComponent',
    run: ({ editor }) => editor.goToMainComponent()
  },
  'selection.resetAllChanges': {
    name: 'resetAllChanges',
    when: 'canResetAllChanges',
    run: ({ editor }) => editor.resetInstanceChanges()
  },
  'selection.pushChangesToMainComponent': {
    name: 'pushChangesToMainComponent',
    when: 'canPushChangesToMainComponent',
    run: ({ editor }) => editor.pushChangesToMainComponent()
  },
  'selection.restoreMainComponent': {
    name: 'restoreMainComponent',
    when: 'canRestoreMainComponent',
    run: ({ editor }) => editor.restoreMainComponent()
  },
  'selection.detachInstance': {
    name: 'detachInstance',
    shortcut: 'MOD+ALT+B',
    keybinding: '$mod+Alt+KeyB',
    when: 'canDetachInstance',
    run: ({ editor }) => editor.detachInstance()
  },
  'selection.detachIcon': {
    name: 'detachIcon',
    when: 'canDetachIcon',
    run: ({ editor }) => {
      const ids = editor.getSelectedNodes().flatMap((node) => (readIcon(node) ? [node.id] : []))
      editor.undo.runBatch('Detach icon', () => ids.forEach((id) => editor.detachIcon(id)))
    }
  }
} satisfies Record<string, CommandDefinition>
