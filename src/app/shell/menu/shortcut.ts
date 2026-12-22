import { editorCommandMetadata, formatShortcut } from '@kalka/vue'

import type { AppMenuActionItem } from '@/app/shell/menu/item'
import { APP_MENU_ITEMS } from '@/app/shell/menu/schema'

/** How each syntax writes the keys menu tokens name their own way; other keys stay as written. */
const TINYKEYS_KEYS: Partial<Record<string, string>> = {
  MOD: '$mod',
  SHIFT: 'Shift',
  ALT: 'Alt',
  '⌫': 'Backspace',
  '↩': 'Enter'
}
const ACCELERATOR_KEYS: Partial<Record<string, string>> = {
  ...TINYKEYS_KEYS,
  MOD: 'CmdOrCtrl',
  CTRL: 'Ctrl'
}

function translateKeys(token: string | undefined, keys: Partial<Record<string, string>>) {
  if (!token) return undefined
  return token
    .split('+')
    .map((key) => keys[key] ?? key)
    .join('+')
}

/** A menu token such as `MOD+SHIFT+S`, as tinykeys binds it. */
export function shortcutTokenToTinykeys(token: string | undefined): string | undefined {
  return translateKeys(token, TINYKEYS_KEYS)
}

/** A menu token such as `MOD+SHIFT+S`, as the native menu writes it. */
export function shortcutTokenToAccelerator(token: string | undefined): string | undefined {
  return translateKeys(token, ACCELERATOR_KEYS)
}

/** An item's key: its own, or that of the command it runs. */
export function menuItemShortcut({ shortcut, command }: AppMenuActionItem): string | undefined {
  return shortcut ?? (command && editorCommandMetadata(command).shortcut)
}

/** The key of a menu item found by its id, as a menu token. */
export function appMenuShortcut(id: string): string | undefined {
  const item = APP_MENU_ITEMS.get(id)
  return item && menuItemShortcut(item)
}

export function appMenuShortcutLabel(id: string): string | undefined {
  return formatShortcut(appMenuShortcut(id))
}

export function appMenuTinykeysShortcut(id: string): string | undefined {
  return shortcutTokenToTinykeys(appMenuShortcut(id))
}

export function appMenuAccelerator(id: string): string | undefined {
  return shortcutTokenToAccelerator(appMenuShortcut(id))
}
