import { watch } from 'vue'

import { useEditorCommands } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { appPreferences } from '@/app/settings/preferences/store'
import { useEditorWindows } from '@/app/shell/editor-windows/list'
import { createEditorMenuActions } from '@/app/shell/menu/actions'
import { changedChecks, menuChecks } from '@/app/shell/menu/checked'
import { useNativeMenuEvents } from '@/app/shell/menu/native-events'
import { runRecentFilesItem, watchRecentFilesMenu } from '@/app/shell/menu/recent-files'
import { APP_MENU_ITEMS } from '@/app/shell/menu/schema'
import { getAppTheme } from '@/app/shell/theme'
import { isTauri } from '@/app/tauri/env'

async function showNativeCheck(id: string, checked: boolean): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core')
  // An item the native menu leaves out, such as a development one, has nothing to show.
  await invoke('set_native_menu_checked', { id, checked }).catch(() => undefined)
}

/**
 * Keeps the native menu's check items showing what they control. The native menu starts them
 * all checked and flips one when clicked, so unsynced items such as Autosave showed the
 * opposite of their state.
 */
export function watchNativeMenuChecks(read: () => Record<string, boolean>): void {
  watch(
    read,
    (next, shown) => {
      for (const [id, checked] of changedChecks(next, shown)) void showNativeCheck(id, checked)
    },
    { immediate: true, deep: true }
  )
}

/** Connects the native menu bar to the open editor. Desktop only; the shell's items are elsewhere. */
export function useEditorMenu() {
  if (!isTauri()) return
  const store = useEditorStore()
  const { runCommand } = useEditorCommands()
  const actions = createEditorMenuActions(store)

  watchRecentFilesMenu()
  useEditorWindows()
  watchNativeMenuChecks(() =>
    menuChecks({
      state: store.state,
      theme: getAppTheme(),
      designIssuesOnCanvas: appPreferences.value.designCheck.showOnCanvas
    })
  )

  useNativeMenuEvents((id) => {
    if (runRecentFilesItem(id)) return
    const item = APP_MENU_ITEMS.get(id)
    if (item?.handler === 'shell') return
    if (item?.command) runCommand(item.command)
    else actions[id]?.()
  })
}
