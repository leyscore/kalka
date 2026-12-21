import { onScopeDispose } from 'vue'

import { roomForStore } from '@/app/collab/rooms'
import { getActiveEditorStore, type EditorStore } from '@/app/editor/active-store'

/**
 * Shows the others in a canvas's room where this person points and what they select.
 *
 * The canvas has the editor through a proxy that follows the active tab, and rooms are kept by
 * tab. A canvas mounts once per tab, as that tab is shown, so the active store then is its own;
 * whatever happens in it later reaches its room only, even from behind another tab.
 */
export function useCanvasCollaborationAwareness(editor: EditorStore) {
  const own = getActiveEditorStore()
  const room = () => roomForStore(own)

  onScopeDispose(
    own.onEditorEvent('selection:changed', (layerIds) => room()?.updateSelection(layerIds))
  )

  return {
    updateCursor(x: number, y: number): void {
      editor.state.cursorCanvasX = x
      editor.state.cursorCanvasY = y
      room()?.updateCursor(x, y, own.state.currentPageId)
    }
  }
}
