import { ref } from 'vue'

import { editorMessages, formatShortcut } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { appMenuShortcut } from '@/app/shell/menu/shortcut'
import { toast } from '@/app/shell/ui'

import { useLeftPanel } from '../left-panel/use'
import { islandsOn, setIslands } from './layout'

/**
 * In islands the left panel is a card that opens from the rail's island and closes again; it is
 * closed each time islands start, so the canvas comes first.
 */
export const leftIslandOpen = ref(false)

/**
 * Closes the card. A panel asked for from elsewhere, such as the agent, is left with it, so asking
 * for it again opens the card again.
 */
export function closeLeftIsland(): void {
  leftIslandOpen.value = false
  useLeftPanel().leaveRequested()
}

/**
 * Turns the full-screen canvas on or off. Turning it on brings the interface back if it was
 * hidden, and says once how to leave.
 */
export function toggleIslands(store: EditorStore): void {
  const on = !islandsOn.value
  setIslands(on)
  if (!on) return
  leftIslandOpen.value = false
  store.state.showUI = true
  const shortcut = formatShortcut(appMenuShortcut('toggle-islands')) ?? ''
  toast.info(editorMessages.get().islandsHint({ shortcut }))
}
