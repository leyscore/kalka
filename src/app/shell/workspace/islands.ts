import { ref } from 'vue'

import { editorMessages, formatShortcut } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { appMenuShortcut } from '@/app/shell/menu/shortcut'
import { toast } from '@/app/shell/ui'

import { islandsOn, setIslands } from './layout'

/**
 * In islands the left panel is a card that opens from the rail's island and closes again; it is
 * closed each time islands start, so the canvas comes first.
 */
export const leftIslandOpen = ref(false)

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
