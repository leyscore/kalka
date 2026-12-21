import { unrefElement } from '@vueuse/core'
import type { ComponentPublicInstance } from 'vue'

import { useFlatReorderDrag } from '@kalka/vue'

/** Lets the rows of a list be dragged into another order; `ids` are those on screen, top to bottom. */
export function useRowDrag(
  ids: () => readonly string[],
  move: (id: string, index: number, visible: readonly string[]) => void
) {
  const { draggingId, instruction, instructionTargetId, setupItem } = useFlatReorderDrag({
    items: () => ids().map((id) => ({ id })),
    onMove: (id, index) => move(id, index, ids())
  })

  return {
    /** A row's `ref` function: makes its element something to drag and to drop on. */
    bind(id: string, row: Element | ComponentPublicInstance | null) {
      const element = row instanceof Element ? row : unrefElement(row)
      setupItem(element instanceof HTMLElement ? element : null, () => ({ id }))
    },
    /** What the theme styles a row by while one is dragged. */
    state(id: string) {
      const target = instructionTargetId.value === id ? instruction.value : null
      return {
        'data-dragging': draggingId.value === id || undefined,
        'data-drop': target?.operation.replace('reorder-', '')
      }
    }
  }
}
