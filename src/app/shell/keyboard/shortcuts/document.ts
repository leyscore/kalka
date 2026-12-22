import { pickColorForSelection } from '@/app/editor/color/eyedropper'
import { openFind } from '@/app/editor/find/state'
import {
  commandShortcuts,
  menuKeys,
  menuShortcut,
  type ShortcutDefinition
} from '@/app/shell/keyboard/definition'
import { hasOpenLayer } from '@/app/shell/keyboard/focus'
import { showNewTab } from '@/app/tabs'

/** Files, tabs, settings, and what the clipboard and the history do with the document. */
export function documentShortcuts(): ShortcutDefinition[] {
  return [
    menuShortcut('copy-properties', { viewing: true }),
    menuShortcut('paste-properties'),
    { id: 'pick-color', keys: 'KeyI', run: ({ store }) => void pickColorForSelection(store) },
    menuShortcut('copy-as-png', { viewing: true }),
    menuShortcut('copy-link', { viewing: true }),
    menuShortcut('export-selection', {
      id: 'export-selection-png',
      viewing: true,
      whileEditingText: true
    }),
    menuShortcut('save-to-version-history'),
    menuShortcut('save-as', { viewing: true, whileEditingText: true }),
    ...commandShortcuts('edit.redo'),
    menuShortcut('settings', { id: 'open-settings', global: true, viewing: true }),
    menuShortcut('close', { id: 'close-tab', viewing: true, whileEditingText: true }),
    menuShortcut('reopen-closed-tab', { viewing: true, whileEditingText: true }),
    {
      id: 'new-tab',
      keys: ['$mod+KeyN', '$mod+KeyT'],
      run: showNewTab,
      viewing: true,
      whileEditingText: true
    },
    {
      // Figma's ⌘F wins over the browser's find, in text being edited and in fields too.
      id: 'find',
      keys: menuKeys('find'),
      run: () => {
        if (!hasOpenLayer()) openFind()
      },
      takesKey: () => !hasOpenLayer(),
      global: true,
      viewing: true
    },
    menuShortcut('selection.rename', { id: 'rename-selection' }),
    ...commandShortcuts('edit.undo', 'selection.duplicate'),
    menuShortcut('save', { whileEditingText: true }),
    menuShortcut('open', { id: 'open-file', viewing: true, whileEditingText: true })
  ]
}
