import { locale, useI18n } from '@kalka/vue'

import { requestAppExit } from '@/app/document/close/exit'
import {
  syncNativeDesignIssuesMenu,
  syncNativeSnappingMenu
} from '@/app/settings/preferences/native-menu'
import { appPreferences } from '@/app/settings/preferences/store'
import type { MenuActions } from '@/app/shell/menu/actions'
import { useNativeMenuEvents } from '@/app/shell/menu/native-events'
import { openStorageWorkspace } from '@/app/shell/menu/navigation'
import { PREFERENCE_MENU_ACTIONS } from '@/app/shell/menu/preference-actions'
import { openExternalLink } from '@/app/shell/ui'
import { checkForAppUpdate } from '@/app/shell/updater/check'
import { isTauri } from '@/app/tauri/env'
import { docsURL } from '@/constants'

/** Shows the stored preferences in the native menu, which starts before they are read. */
async function showStoredPreferences(): Promise<void> {
  const { editing, designCheck } = appPreferences.value
  const results = await Promise.allSettled([
    syncNativeSnappingMenu(editing.snapping),
    syncNativeDesignIssuesMenu(designCheck.showOnCanvas)
  ])
  for (const result of results)
    if (result.status === 'rejected')
      console.error('[Menu] Failed to show the preferences in the native menu:', result.reason)
}

/**
 * Connects the native menu's items that need no open editor: those the schema marks `shell`, and
 * Kalka's own in the macOS application menu. Desktop only.
 */
export function useShellMenu() {
  if (!isTauri()) return
  void showStoredPreferences()

  const { updates } = useI18n()
  const actions: MenuActions = {
    ...PREFERENCE_MENU_ACTIONS,
    'open-storage-workspace': () =>
      void import('@/router').then(({ default: router }) => openStorageWorkspace(router)),
    documentation: () => void openExternalLink(docsURL(locale.get())),
    'check-updates': () => void checkForAppUpdate({ messages: updates }),
    quit: () => void requestAppExit()
  }
  useNativeMenuEvents((id) => actions[id]?.())
}
