import {
  item,
  SEPARATOR,
  type AppMenuGroupSchema,
  type AppMenuSeparatorItem
} from '@/app/shell/menu/item'

/** Expands to each editor window's documents, in the native menu and in the app's own. */
export const WINDOW_LIST_MENU_ID = 'window-list'

const NATIVE_SEPARATOR: AppMenuSeparatorItem = { type: 'separator', target: 'native' }

/**
 * The desktop app's Window menu, as on any Mac app: the system's own window items, then the open
 * editor windows with their documents; choosing one brings its window forward on that tab.
 */
export const WINDOW_MENU: AppMenuGroupSchema = {
  label: 'Window',
  target: 'desktop',
  items: [
    item('window-minimize', 'Minimize', { target: 'native' }),
    item('window-zoom', 'Zoom', { target: 'native' }),
    NATIVE_SEPARATOR,
    item('move-tab-to-new-window', 'Move Tab to New Window', { message: 'moveTabToNewWindow' }),
    SEPARATOR,
    item(WINDOW_LIST_MENU_ID, 'Windows'),
    NATIVE_SEPARATOR,
    item('window-front', 'Bring All to Front', { target: 'native' })
  ]
}
