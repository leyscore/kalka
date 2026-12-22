import type { SnappingPreferences } from '@kalka/core/editor'
import { useI18n } from '@kalka/vue'

import { setEditingPreference, setSnappingPreference } from '@/app/settings/preferences/apply'
import {
  appPreferences,
  updateAgentBreakpoints,
  updateAutoPrototype
} from '@/app/settings/preferences/store'

/** A preference that is on or off, with what the page says about it. */
export interface PreferenceToggle {
  /** The end of its test hook, `settings-<id>`. */
  id: string
  label: string
  description: string
  on: boolean
  set: (on: boolean) => void
}

/** The on/off preferences of Settings › Preferences that come several to a group. */
export function usePreferenceToggles() {
  const { settings } = useI18n()
  const snap = (what: keyof SnappingPreferences) => ({
    on: appPreferences.value.editing.snapping[what],
    set: (on: boolean) => setSnappingPreference(what, on)
  })

  /** What Kalka adds on its own when an agent finishes. */
  function agentWork(): PreferenceToggle[] {
    const { agentBreakpoints, autoPrototype } = appPreferences.value.workflow
    return [
      {
        id: 'auto-responsive',
        label: settings.value.autoResponsive,
        description: settings.value.autoResponsiveDescription,
        on: agentBreakpoints,
        set: updateAgentBreakpoints
      },
      {
        id: 'auto-prototype',
        label: settings.value.autoPrototype,
        description: settings.value.autoPrototypeDescription,
        on: autoPrototype,
        set: updateAutoPrototype
      }
    ]
  }

  function snapping(): PreferenceToggle[] {
    return [
      {
        id: 'snap-geometry',
        label: settings.value.snapToGeometry,
        description: settings.value.snapToGeometryDescription,
        ...snap('geometry')
      },
      {
        id: 'snap-objects',
        label: settings.value.snapToObjects,
        description: settings.value.snapToObjectsDescription,
        ...snap('objects')
      },
      {
        id: 'snap-pixel-grid',
        label: settings.value.snapToPixelGrid,
        description: settings.value.snapToPixelGridDescription,
        ...snap('pixelGrid')
      }
    ]
  }

  function drawing(): PreferenceToggle[] {
    const { keepToolSelected, renameDuplicates } = appPreferences.value.editing
    return [
      {
        id: 'keep-tool-selected',
        label: settings.value.keepToolSelected,
        description: settings.value.keepToolSelectedDescription,
        on: keepToolSelected,
        set: (on) => setEditingPreference('keepToolSelected', on)
      },
      {
        id: 'rename-duplicates',
        label: settings.value.renameDuplicatedLayers,
        description: settings.value.renameDuplicatedLayersDescription,
        on: renameDuplicates,
        set: (on) => setEditingPreference('renameDuplicates', on)
      }
    ]
  }

  return { agentWork, snapping, drawing }
}
