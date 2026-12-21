import { tryOnScopeDispose } from '@vueuse/core'

import { roomForStore } from '@/app/collab/rooms'
import { getActiveEditorStore, type EditorStore } from '@/app/editor/active-store'

/**
 * Publishes a canvas's cursor and selection to the room its own tab is in, and no other.
 *
 * Canvases read the editor through a proxy that follows the active tab, which no room is keyed
 * by. Every canvas is keyed by its tab, so the tab's own store is the active one while it mounts.
 */
export function useCanvasCollaborationAwareness({ state }: EditorStore) {
  const tab = getActiveEditorStore()
  const room = () => roomForStore(tab)
  tryOnScopeDispose(tab.onEditorEvent('selection:changed', (ids) => room()?.updateSelection(ids)))

  return {
    updateCursor(x: number, y: number) {
      Object.assign(state, { cursorCanvasX: x, cursorCanvasY: y })
      room()?.updateCursor(x, y, tab.state.currentPageId)
    }
  }
}
