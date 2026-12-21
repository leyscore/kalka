import type { AppMenuActionItem, AppMenuEntry } from '@/app/shell/menu/item'
import { APP_MENU_APP_ITEMS, APP_MENU_SCHEMA } from '@/app/shell/menu/schema'
import { menuItemShortcut, shortcutTokenToAccelerator } from '@/app/shell/menu/shortcut'

export const MENU_PATH = 'electron/generated/menu.json'
export const APP_MENU_PATH = 'electron/generated/app-menu.json'

/** The native key for an item; an empty `accelerator` keeps a shortcut the canvas handles off it. */
function nativeKey(item: AppMenuActionItem): string | undefined {
  return (item.accelerator ?? shortcutTokenToAccelerator(menuItemShortcut(item))) || undefined
}

/** Leaves out what only the app's own menu shows. */
function native<T extends { target?: string }>(entries: readonly T[]): T[] {
  return entries.filter(({ target }) => target !== 'browser')
}

function nativeEntry(entry: AppMenuEntry): object {
  if (entry.type === 'separator') return { type: entry.type }
  const { id, label, checkbox, sub } = entry
  return {
    id,
    label,
    accelerator: nativeKey(entry),
    checkbox,
    sub: sub && native(sub).map(nativeEntry)
  }
}

function renderJSON(value: object): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

export function renderMenu(): string {
  return renderJSON(
    native(APP_MENU_SCHEMA).map(({ label, items }) => ({
      label,
      items: native(items).map(nativeEntry)
    }))
  )
}

/** The application menu's items, keyed by id so the native side cannot silently drop a label. */
function renderAppMenu(): string {
  return renderJSON(
    Object.fromEntries(
      APP_MENU_APP_ITEMS.map((item) => [
        item.id,
        { label: item.label, accelerator: nativeKey(item) }
      ])
    )
  )
}

/** The committed files, by path from the repository's root. */
export const MENU_ARTIFACTS: Record<string, () => string> = {
  [MENU_PATH]: renderMenu,
  [APP_MENU_PATH]: renderAppMenu
}
