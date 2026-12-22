import type { SnappingPreferences } from '@kalka/core/editor'

import { isTauri } from '@/app/tauri/env'

/** Checks items of the desktop app's own menu, or clears them. In a browser there is none. */
async function checkMenuItems(items: Record<string, boolean>): Promise<void> {
  if (!isTauri()) return
  const { invoke } = await import('@tauri-apps/api/core')
  await Promise.all(
    Object.entries(items).map(([id, checked]) => invoke('set_native_menu_checked', { id, checked }))
  )
}

export function syncNativeSnappingMenu(snapping: SnappingPreferences): Promise<void> {
  return checkMenuItems({
    'snap-geometry': snapping.geometry,
    'snap-objects': snapping.objects,
    'snap-pixel-grid': snapping.pixelGrid
  })
}

export function syncNativeDesignIssuesMenu(shown: boolean): Promise<void> {
  return checkMenuItems({ 'view-design-issues': shown })
}
