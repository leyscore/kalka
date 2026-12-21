import type { SnappingPreferences } from '@kalka/core/editor'

import type { EditorStore } from '@/app/editor/active-store'
import { defaultPropertiesToCSS } from '@/app/editor/selection/default-properties'
import { getTabsSnapshot } from '@/app/tabs'

import { syncNativeDesignIssuesMenu, syncNativeSnappingMenu } from './native-menu'
import {
  appPreferences,
  updateDesignCheckPreferences,
  updateEditingPreferences,
  updateSnappingPreferences,
  type DesignCheckPreset
} from './store'

/** A menu that shows the old choice is no reason to refuse the new one. */
function reportMenu(what: string) {
  return (error: unknown) => {
    console.error(`[Settings] Failed to synchronize the native ${what} menu:`, error)
  }
}

/** Gives the open files a choice that is already stored, as they each hold their own. */
function forEachOpenEditor(give: (store: EditorStore) => void): void {
  for (const { store } of getTabsSnapshot()) give(store)
}

/** Changes what layers snap to, in every open file and in the desktop app's menu. */
export function applySnappingPreferences(changes: Partial<SnappingPreferences>): void {
  updateSnappingPreferences(changes)
  const { snapping } = appPreferences.value.editing
  forEachOpenEditor(({ state }) => {
    state.snappingPreferences = { ...snapping }
  })
  syncNativeSnappingMenu(snapping).catch(reportMenu('snapping'))
}

export function setSnappingPreference(target: keyof SnappingPreferences, snaps: boolean): void {
  applySnappingPreferences({ [target]: snaps })
}

export function setEditingPreference(
  name: 'keepToolSelected' | 'renameDuplicates',
  enabled: boolean
): void {
  updateEditingPreferences({ [name]: enabled })
  forEachOpenEditor(({ state }) => {
    state[name] = enabled
  })
}

/**
 * Figma's Set default properties: new shapes, or new texts, take the selected layer's look, in
 * every open file and the next time the app opens, as Figma keeps them.
 */
export function setDefaultProperties(from: EditorStore): boolean {
  if (!from.setDefaultPropertiesFromSelection()) return false
  const look = from.state.defaultLayerProperties
  if (!look) return false
  updateEditingPreferences({ defaultProperties: defaultPropertiesToCSS(look) })
  forEachOpenEditor((store) => {
    if (store !== from) store.state.defaultLayerProperties = structuredClone(look)
  })
  return true
}

export function setDesignIssuesOnCanvas(shown: boolean): void {
  updateDesignCheckPreferences({ showOnCanvas: shown })
  syncNativeDesignIssuesMenu(shown).catch(reportMenu('design issues'))
}

export function setDesignCheckPreset(preset: DesignCheckPreset): void {
  updateDesignCheckPreferences({ preset })
}

export function turnOffDesignCheckRule(rule: string): void {
  const { disabledRules } = appPreferences.value.designCheck
  if (!disabledRules.includes(rule)) {
    updateDesignCheckPreferences({ disabledRules: [...disabledRules, rule] })
  }
}

export function turnOnDesignCheckRules(): void {
  updateDesignCheckPreferences({ disabledRules: [] })
}
