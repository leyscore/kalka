import type { EditorCommandId, menuMessages } from '@kalka/vue'

/** Where an item shows: `desktop` is the native menu plus the app's own menu in the desktop app. */
export type AppMenuTarget = 'all' | 'browser' | 'native' | 'desktop'

/** Which part of the app answers a native menu item: the open editor, or the shell around it. */
export type AppMenuHandler = 'editor' | 'shell'

export type AppMenuMessage = keyof ReturnType<typeof menuMessages.get>

export type AppMenuIcon = 'download' | 'eye' | 'file' | 'layers' | 'pencil' | 'type' | 'variables'

/** How the command palette shows an item, where it differs from the menu. */
export interface AppMenuPaletteMetadata {
  icon?: AppMenuIcon
  label?: AppMenuMessage
  description?: string
  keywords?: string[]
}

export interface AppMenuActionItem {
  type?: 'item'
  id: string
  /** The English name, which the native menu shows. */
  label: string
  /** The message naming it in the app's own menu; without one, `label` is shown as it is. */
  message?: AppMenuMessage
  shortcut?: string
  /** The native key, where it is not `shortcut`; empty leaves the key to the canvas. */
  accelerator?: string
  command?: EditorCommandId
  checkbox?: boolean
  target?: AppMenuTarget
  handler?: AppMenuHandler
  palette?: AppMenuPaletteMetadata
  sub?: AppMenuEntry[]
}

export interface AppMenuSeparatorItem {
  type: 'separator'
  target?: AppMenuTarget
}

export type AppMenuEntry = AppMenuActionItem | AppMenuSeparatorItem

export interface AppMenuGroupSchema {
  label: string
  target?: AppMenuTarget
  paletteIcon?: AppMenuIcon
  items: AppMenuEntry[]
}

type ItemOptions = Omit<AppMenuActionItem, 'type' | 'id' | 'label' | 'command' | 'checkbox' | 'sub'>

export const SEPARATOR: AppMenuSeparatorItem = { type: 'separator' }

export function item(id: string, label: string, options?: ItemOptions): AppMenuActionItem {
  return { id, label, ...options }
}

/** An editor command, which brings its own name and key. */
export function command(
  id: EditorCommandId,
  label: string,
  options?: ItemOptions
): AppMenuActionItem {
  return { id, label, command: id, ...options }
}

/** An item with a tick; `MENU_CHECKS` says when it is ticked. */
export function check(id: string, label: string, options?: ItemOptions): AppMenuActionItem {
  return { id, label, checkbox: true, ...options }
}

export function submenu(
  id: string,
  label: string,
  sub: AppMenuEntry[],
  options?: ItemOptions
): AppMenuActionItem {
  return { id, label, sub, ...options }
}

/** Every item under these entries, submenus included. */
export function menuItems(entries: readonly AppMenuEntry[]): AppMenuActionItem[] {
  return entries.flatMap((entry) =>
    entry.type === 'separator' ? [] : [entry, ...menuItems(entry.sub ?? [])]
  )
}
