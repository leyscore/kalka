import { editorCommandMetadata } from '@kalka/vue'

import { APP_MENU_APP_ITEMS, APP_MENU_SCHEMA } from '@/app/shell/menu/schema'
import type { AppMenuActionItem, AppMenuEntry, AppMenuGroupSchema } from '@/app/shell/menu/schema'
import { shortcutTokenToAccelerator } from '@/app/shell/menu/shortcut'

type NativeItem = Pick<AppMenuActionItem, 'id' | 'label' | 'accelerator' | 'checkbox'> & {
  sub?: NativeEntry[]
}
type NativeEntry = NativeItem | { type: 'separator' }

/** An item's key in the native menu. An empty `accelerator` leaves its shortcut to the canvas. */
function nativeKey({ accelerator, shortcut, command }: AppMenuActionItem): string | undefined {
  if (accelerator !== undefined) return accelerator || undefined
  const token = shortcut ?? (command && editorCommandMetadata(command).shortcut)
  return shortcutTokenToAccelerator(token) || undefined
}

function nativeEntries(entries: readonly AppMenuEntry[]): NativeEntry[] {
  return entries.flatMap((entry): NativeEntry[] => {
    if (entry.target === 'browser') return []
    if (entry.type === 'separator') return [{ type: 'separator' }]
    const { id, label, checkbox, sub } = entry
    return [{ id, label, accelerator: nativeKey(entry), checkbox, sub: sub && nativeEntries(sub) }]
  })
}

function menuBar(menus: readonly AppMenuGroupSchema[]) {
  return menus
    .filter((menu) => menu.target !== 'browser')
    .map((menu) => ({
      label: menu.label,
      items: nativeEntries(menu.items)
    }))
}

/** Keyed by id, so the native builder cannot drop a label without noticing. */
function applicationMenu() {
  return Object.fromEntries(
    APP_MENU_APP_ITEMS.map((item) => [item.id, { label: item.label, accelerator: nativeKey(item) }])
  )
}

/** What each committed file of the native menu must hold, by its path in the repository. */
export function nativeMenuFiles(): Map<string, string> {
  const menus = { menu: menuBar(APP_MENU_SCHEMA), 'app-menu': applicationMenu() }
  return new Map(
    Object.entries(menus).map(([name, content]) => [
      `electron/generated/${name}.json`,
      `${JSON.stringify(content, null, 2)}\n`
    ])
  )
}
