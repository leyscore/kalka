import { readIcon } from '@kalka/scene-graph'

import { commandSpecs } from '#vue/editor/commands/spec'

/** Main components, their instances and slots, and icons. */
export const componentCommands = commandSpecs({
  'selection.createComponent': {
    label: 'createComponent',
    needs: 'canCreateComponent',
    shortcut: 'MOD+ALT+K',
    testId: 'context-create-component',
    run: ({ editor }) => editor.createComponentFromSelection()
  },
  'selection.createMultipleComponents': {
    label: 'createMultipleComponents',
    needs: 'canCreateMultipleComponents',
    run: ({ editor }) => editor.createMultipleComponents()
  },
  'selection.createComponentSet': {
    label: 'createComponentSet',
    needs: 'canCreateComponentSet',
    shortcut: 'MOD+SHIFT+K',
    run: ({ editor }) => editor.createComponentSetFromComponents()
  },
  'selection.createSlot': {
    label: 'createSlot',
    needs: 'canCreateSlot',
    testId: 'context-create-slot',
    run: ({ editor }) => editor.createSlot()
  },

  'selection.createInstance': {
    label: 'createInstance',
    needs: 'canCreateInstance',
    run: ({ editor }) => {
      const component = editor.getSelectedNode()
      if (component?.type === 'COMPONENT') editor.createInstanceFromComponent(component.id)
    }
  },
  'selection.goToMainComponent': {
    label: 'goToMainComponent',
    needs: 'canGoToMainComponent',
    run: ({ editor }) => editor.goToMainComponent()
  },
  'selection.restoreMainComponent': {
    label: 'restoreMainComponent',
    needs: 'canRestoreMainComponent',
    run: ({ editor }) => editor.restoreMainComponent()
  },
  'selection.pushChangesToMainComponent': {
    label: 'pushChangesToMainComponent',
    needs: 'canPushChangesToMainComponent',
    run: ({ editor }) => editor.pushChangesToMainComponent()
  },
  'selection.resetAllChanges': {
    label: 'resetAllChanges',
    needs: 'canResetAllChanges',
    run: ({ editor }) => editor.resetInstanceChanges()
  },

  'selection.detachInstance': {
    label: 'detachInstance',
    needs: 'canDetachInstance',
    shortcut: 'MOD+ALT+B',
    run: ({ editor }) => editor.detachInstance()
  },
  'selection.detachIcon': {
    label: 'detachIcon',
    needs: 'canDetachIcon',
    run: ({ editor }) => {
      const icons = editor.getSelectedNodes().filter((layer) => readIcon(layer))
      editor.undo.runBatch('Detach icon', () => {
        for (const { id } of icons) editor.detachIcon(id)
      })
    }
  }
})
