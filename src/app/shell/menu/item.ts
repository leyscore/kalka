import type { CommandPaletteItem, EditorCommandId, menuMessages } from '@kalka/vue'

/** Where an item shows: `desktop` is the native menu plus the app's own menu in the desktop app. */
export type AppMenuTarget = 'all' | 'browser' | 'native' | 'desktop'

/** Which part of the app answers a native menu item: the open editor, or the shell around it. */
export type AppMenuHandler = 'editor' | 'shell'

export type AppMenuMessage = keyof ReturnType<typeof menuMessages.get>

export type AppMenuIcon = 'download' | 'eye' | 'file' | 'layers' | 'pencil' | 'type' | 'variables'

/** How the command palette shows an item, where it differs from the menu. */
export interface AppMenuPaletteMetadata extends Pick<
  CommandPaletteItem,
  'description' | 'keywords'
> {
  icon?: AppMenuIcon
  label?: AppMenuMessage
}

interface Targeted {
  target?: AppMenuTarget
}

/** What any item can say beyond its id and name. */
export interface AppMenuItemOptions extends Targeted {
  /** The message naming it in the app's own menu; without one, `label` is shown as it is. */
  message?: AppMenuMessage
  shortcut?: string
  /** The native key, where it is not `shortcut`; empty leaves the key to the canvas. */
  accelerator?: string
  handler?: AppMenuHandler
  palette?: AppMenuPaletteMetadata
}

/** An item as `item`, `command`, `check` and `submenu` make it. */
export interface AppMenuActionItem extends AppMenuItemOptions {
  type?: 'item'
  id: string
  /** The English name, which the native menu shows. */
  label: string
  /** The editor command it runs, a tick beside it, or the entries it opens. */
  command?: EditorCommandId
  checkbox?: boolean
  sub?: AppMenuEntry[]
}

export interface AppMenuSeparatorItem extends Targeted {
  type: 'separator'
}

export type AppMenuEntry = AppMenuActionItem | AppMenuSeparatorItem

export interface AppMenuGroupSchema extends Targeted {
  label: string
  paletteIcon?: AppMenuIcon
  items: AppMenuEntry[]
}

export const SEPARATOR: AppMenuSeparatorItem = { type: 'separator' }

export function item(id: string, label: string, options?: AppMenuItemOptions): AppMenuActionItem {
  return { id, label, ...options }
}

/** An editor command, which brings its own name and key. */
export function command(
  id: EditorCommandId,
  label: string,
  options?: AppMenuItemOptions
): AppMenuActionItem {
  return { id, label, command: id, ...options }
}

/** An item with a tick; `MENU_CHECKS` says when it is ticked. */
export function check(id: string, label: string, options?: AppMenuItemOptions): AppMenuActionItem {
  return { id, label, checkbox: true, ...options }
}

export function submenu(
  id: string,
  label: string,
  sub: AppMenuEntry[],
  options?: AppMenuItemOptions
): AppMenuActionItem {
  return { id, label, sub, ...options }
}

/** Every item under these entries, submenus included. */
export function menuItems(entries: readonly AppMenuEntry[]): AppMenuActionItem[] {
  return entries.flatMap((entry) =>
    entry.type === 'separator' ? [] : [entry, ...menuItems(entry.sub ?? [])]
  )
}
