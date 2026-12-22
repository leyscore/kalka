import { useEventListener } from '@vueuse/core'

import type { Vector } from '@kalka/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'
import { appPreferences } from '@/app/settings/preferences/store'
import { isEditing, ownsArrowKeys } from '@/app/shell/keyboard/focus'
import { isReservedShortcut } from '@/app/shell/keyboard/reserved'

const ARROWS: Partial<Record<string, Vector>> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }
}

/** The arrows move the selected layers a small step, or a large one with Shift. */
export function bindNudgeKeys(store: EditorStore): void {
  useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    const { state } = store
    if (state.editingTextId || isEditing(event) || ownsArrowKeys(event)) return
    if (isReservedShortcut(event)) event.preventDefault()

    const arrow = ARROWS[event.code]
    if (!arrow || event.metaKey || event.ctrlKey || event.altKey) return
    if (state.viewOnly || state.selectedIds.size === 0) return
    const { small, large } = appPreferences.value.editing.nudge
    const step = event.shiftKey ? large : small
    store.nudgeSelected(arrow.x * step, arrow.y * step)
    event.preventDefault()
  })
}
