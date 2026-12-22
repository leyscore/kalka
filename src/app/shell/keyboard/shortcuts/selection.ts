import { commandShortcuts, type ShortcutDefinition } from '@/app/shell/keyboard/definition'
import { isCanvasKey } from '@/app/shell/keyboard/focus'
import {
  deleteSelection,
  leaveOrDeselect,
  openSelection,
  selectParent,
  selectSibling
} from '@/app/shell/keyboard/selection'

/** Tab and Shift+Tab, which move through layers on the canvas and through controls elsewhere. */
function siblingShortcut(keys: string, step: 1 | -1): ShortcutDefinition {
  return {
    id: `select-sibling-${step}`,
    keys,
    run: ({ store }, event) => {
      if (isCanvasKey(event) && selectSibling(store, step)) event.preventDefault()
    },
    takesKey: () => false,
    viewing: true
  }
}

/** Choosing layers, going into them and out again, and deleting them. */
export function selectionShortcuts(): ShortcutDefinition[] {
  return [
    ...commandShortcuts(
      'selection.toggleVisibility',
      'selection.toggleLock',
      'selection.selectMatchingLayers',
      'selection.selectAll',
      'selection.selectInverse'
    ),
    { id: 'delete-backspace', keys: 'Backspace', run: (context) => deleteSelection(context) },
    { id: 'delete', keys: 'Delete', run: (context) => deleteSelection(context) },
    {
      id: 'delete-alt',
      keys: 'Alt+Delete',
      run: (context) => deleteSelection(context, { breakPath: true })
    },
    { id: 'enter', keys: 'Enter', run: ({ store }) => openSelection(store) },
    {
      id: 'select-parent',
      keys: ['Shift+Enter', 'Backslash'],
      run: ({ store }) => selectParent(store),
      viewing: true
    },
    siblingShortcut('Tab', 1),
    siblingShortcut('Shift+Tab', -1),
    {
      id: 'escape',
      keys: 'Escape',
      run: ({ store }) => leaveOrDeselect(store),
      preview: true,
      viewing: true
    }
  ]
}
