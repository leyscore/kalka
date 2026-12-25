import { ref, shallowRef } from 'vue'

import { getActiveEditorStore, type EditorStore } from '@/app/editor/active-store'

/** What a layer picked on the canvas is for: the icon of the site, or the links to a page. */
export type LaunchPick = { use: 'icon' } | { use: 'share'; screenId: string; page: string }

/** The Prepare for launch dialog, and the layer it waits for while someone picks one. */
export const launchDialog = {
  open: ref(false),
  /** The site, or one of its pages by its screen. */
  subject: ref('site'),
  picking: shallowRef<(LaunchPick & { store: EditorStore }) | null>(null)
}

export function openLaunchDialog(): void {
  launchDialog.picking.value = null
  launchDialog.open.value = true
}

/** Steps aside until a layer is picked on the canvas. */
export function pickForLaunch(pick: LaunchPick): void {
  launchDialog.open.value = false
  launchDialog.picking.value = { ...pick, store: getActiveEditorStore() }
}

/** Uses the layer picked, or none, and comes back to the dialog. */
export function endPick(layerId?: string): void {
  const pick = launchDialog.picking.value
  if (pick && layerId) {
    if (pick.use === 'icon') pick.store.setSiteDetails({ icon: layerId })
    else pick.store.setPageDetails(pick.screenId, { shareImage: layerId })
  }
  openLaunchDialog()
}
