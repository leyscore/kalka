import type { SnappingPreferences } from '@kalka/core/editor'

import { openSettings } from '@/app/settings/open'
import {
  setDesignIssuesOnCanvas,
  setEditingPreference,
  setSnappingPreference
} from '@/app/settings/preferences/apply'
import { appPreferences } from '@/app/settings/preferences/store'
import { setAppTheme } from '@/app/shell/theme'

function toggleSnapping(target: keyof SnappingPreferences) {
  return () => setSnappingPreference(target, !appPreferences.value.editing.snapping[target])
}

function toggleEditing(preference: 'keepToolSelected' | 'renameDuplicates') {
  return () => setEditingPreference(preference, !appPreferences.value.editing[preference])
}

/** The menu items that change the app's own preferences, whatever document is open. */
export const PREFERENCE_MENU_ACTIONS = {
  settings: openSettings,
  'nudge-amount': openSettings,
  'snap-geometry': toggleSnapping('geometry'),
  'snap-objects': toggleSnapping('objects'),
  'snap-pixel-grid': toggleSnapping('pixelGrid'),
  'keep-tool-selected': toggleEditing('keepToolSelected'),
  'rename-duplicated-layers': toggleEditing('renameDuplicates'),
  'view-design-issues': () =>
    setDesignIssuesOnCanvas(!appPreferences.value.designCheck.showOnCanvas),
  'theme-light': () => setAppTheme('light'),
  'theme-dark': () => setAppTheme('dark'),
  'theme-auto': () => setAppTheme('auto')
}
