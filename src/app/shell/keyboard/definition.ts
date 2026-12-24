import { editorCommandMetadata, type EditorCommandId } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import type { MenuActions } from '@/app/shell/menu/actions'
import { appMenuShortcut, shortcutTokenToTinykeys } from '@/app/shell/menu/shortcut'

/** What a shortcut can act on: the open document, and the parts of the app around it. */
export interface ShortcutContext {
  store: EditorStore
  /** The app menu's items, by id, on the open document. */
  menu: MenuActions
  runCommand: (command: EditorCommandId) => void
  /** Shows the agent's conversation, or the panel it took the place of. */
  toggleAgent: () => void
  /** One digit of an opacity, which the digits typed right after it complete. */
  typeOpacity: (digit: string) => void
}

export interface ShortcutDefinition {
  /** What a press records, so the keyboard shortcuts panel shows it as used. */
  id: string
  keys: string | string[]
  run: (context: ShortcutContext, event: KeyboardEvent) => void
  /** Whether the browser's own use of the key is held back; it is, unless this says otherwise. */
  takesKey?: (event: KeyboardEvent) => boolean
  /** Whether it also works in fields, menus and dialogs. */
  global?: boolean
  /** Still active in preview, where other shortcuts are off. */
  preview?: boolean
  /** Whether it works in a document open to view only: it looks, selects or copies, never edits. */
  viewing?: boolean
  /** Whether it also works while text is edited, as saving and opening do in Figma. */
  whileEditingText?: boolean
}

type ShortcutOptions = Omit<ShortcutDefinition, 'id' | 'keys' | 'run'> & {
  /** The id a press records, where it is not the menu item's. */
  id?: string
  /** Its keys, where they are not only the ones the menu shows. */
  keys?: string | string[]
}

/**
 * The key an item of the app menu shows. Letters are bound as codes, which the keyboard layout
 * settles (`shortcutCode`): Option types another character on a Mac, and so do letters in Cyrillic.
 */
export function menuKeys(item: string): string {
  const keys = shortcutTokenToTinykeys(appMenuShortcut(item))
  if (!keys) throw new Error(`The menu item "${item}" shows no key to bind`)
  return keys.replace(/(?<=^|\+)[A-Z]$/, 'Key$&')
}

/** A shortcut that does what an item of the app menu does. */
export function menuShortcut(item: string, options: ShortcutOptions = {}): ShortcutDefinition {
  const { id = item, keys = menuKeys(item), ...rest } = options
  return { id, keys, run: ({ menu }) => menu[item]?.(), ...rest }
}

/** Commands that only look at or select layers, which a document open to view only keeps. */
const VIEWING_COMMANDS: ReadonlySet<EditorCommandId> = new Set([
  'view.zoom100',
  'view.zoomFit',
  'view.zoomSelection',
  'selection.selectAll',
  'selection.selectInverse',
  'selection.selectMatchingLayers'
])

/** The shortcuts of editor commands, with the keys the commands declare. */
export function commandShortcuts(...commands: EditorCommandId[]): ShortcutDefinition[] {
  return commands.flatMap((id) => {
    const { keybinding: keys } = editorCommandMetadata(id)
    if (!keys) return []
    return { id, keys, run: ({ runCommand }) => runCommand(id), viewing: VIEWING_COMMANDS.has(id) }
  })
}
