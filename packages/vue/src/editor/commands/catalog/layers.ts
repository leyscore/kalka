import { toggleMaskCommand } from '#vue/editor/commands/catalog/mask'
import { commandSpecs } from '#vue/editor/commands/spec'

/** Copying and removing layers, the frames and groups around them, and how they show. */
export const layerCommands = commandSpecs({
  'selection.duplicate': {
    label: 'duplicate',
    needs: 'canDuplicate',
    shortcut: 'MOD+D',
    testId: 'context-duplicate',
    run: ({ editor }) => editor.duplicateSelected()
  },
  // The canvas handles the key itself, since text and vector editing use it too.
  'selection.delete': {
    label: 'delete',
    needs: 'canDelete',
    shortcut: '⌫',
    bindings: [],
    testId: 'context-delete',
    run: ({ editor }) => editor.deleteSelected()
  },
  'selection.moveToPage': {
    label: 'moveToPage',
    needs: 'canMoveToPage',
    run: ({ otherPages, moveSelectionToPage }) => moveSelectionToPage(otherPages()[0].id)
  },

  'selection.group': {
    label: 'groupSelection',
    needs: 'canGroup',
    shortcut: 'MOD+G',
    testId: 'context-group',
    run: ({ editor }) => editor.groupSelected()
  },
  'selection.ungroup': {
    label: 'ungroup',
    needs: 'canUngroup',
    shortcut: 'MOD+SHIFT+G',
    run: ({ editor }) => editor.ungroupSelected()
  },
  'selection.frameSelection': {
    label: 'frameSelection',
    needs: 'canFrameSelection',
    shortcut: 'MOD+ALT+G',
    testId: 'context-frame-selection',
    run: ({ editor }) => editor.frameSelection()
  },
  'selection.removeFrame': {
    label: 'removeFrame',
    needs: 'canRemoveFrame',
    run: ({ editor }) => editor.removeFrameSelected()
  },
  'selection.resizeToFit': {
    label: 'resizeToFit',
    needs: 'canResizeToFit',
    shortcut: 'MOD+ALT+SHIFT+R',
    run: ({ editor }) => editor.resizeToFitSelected()
  },
  'selection.wrapInAutoLayout': {
    label: 'addAutoLayout',
    needs: 'canWrapInAutoLayout',
    shortcut: 'SHIFT+A',
    run: ({ editor }) => editor.wrapInAutoLayout()
  },

  'selection.toggleMask': toggleMaskCommand,
  'selection.toggleVisibility': {
    label: 'showHide',
    needs: 'canToggleVisibility',
    shortcut: 'MOD+SHIFT+H',
    testId: 'context-toggle-visibility',
    run: ({ editor }) => editor.toggleVisibility()
  },
  'selection.toggleLock': {
    label: 'lockUnlock',
    needs: 'canToggleLock',
    shortcut: 'MOD+SHIFT+L',
    testId: 'context-toggle-lock',
    run: ({ editor }) => editor.toggleLock()
  },
  'selection.hideOtherLayers': {
    label: 'hideOtherLayers',
    needs: 'canFlip',
    run: ({ editor }) => editor.hideOtherLayers()
  }
})
