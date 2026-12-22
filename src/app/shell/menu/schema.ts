import { ARRANGE_MENU } from '@/app/shell/menu/groups/arrange'
import { EDIT_MENU } from '@/app/shell/menu/groups/edit'
import { FILE_MENU } from '@/app/shell/menu/groups/file'
import { OBJECT_MENU } from '@/app/shell/menu/groups/object'
import { TEXT_MENU } from '@/app/shell/menu/groups/text'
import { VECTOR_MENU } from '@/app/shell/menu/groups/vector'
import { VIEW_MENU } from '@/app/shell/menu/groups/view'
import { WINDOW_MENU } from '@/app/shell/menu/groups/window'
import {
  item,
  menuItems,
  type AppMenuActionItem,
  type AppMenuGroupSchema
} from '@/app/shell/menu/item'

export type { AppMenuActionItem, AppMenuEntry, AppMenuGroupSchema } from '@/app/shell/menu/item'

/**
 * The app's menus, once for every place that shows them: the menu behind the logo, the command
 * palette, the shortcuts panel and the native menu bar generated from them.
 */
export const APP_MENU_SCHEMA: AppMenuGroupSchema[] = [
  FILE_MENU,
  EDIT_MENU,
  VIEW_MENU,
  OBJECT_MENU,
  VECTOR_MENU,
  TEXT_MENU,
  ARRANGE_MENU,
  WINDOW_MENU
]

/** Every item of every menu, by id. */
export const APP_MENU_ITEMS: ReadonlyMap<string, AppMenuActionItem> = new Map(
  APP_MENU_SCHEMA.flatMap((group) => menuItems(group.items)).map((entry) => [entry.id, entry])
)

/**
 * Kalka's own items in the macOS application menu. The system's items (About, Services, Hide) sit
 * between them, so the native side places them and only their names and keys are shared here.
 */
export const APP_MENU_APP_ITEMS: AppMenuActionItem[] = [
  item('about', 'About Kalka'),
  item('check-updates', 'Check for Updates…'),
  item('quit', 'Quit Kalka', { shortcut: 'MOD+Q' })
]
