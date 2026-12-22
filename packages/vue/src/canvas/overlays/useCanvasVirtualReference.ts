import { computed, type Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'
import type { Vector } from '@kalka/scene-graph/primitives'

import { screenPoint } from '#vue/canvas/svg-overlay/draw'

/** What a popover opens against: a point of the canvas, wherever the view shows it now. */
export function useCanvasVirtualReference(
  canvasRef: Readonly<Ref<HTMLElement | null>>,
  { state }: Pick<Editor, 'state'>,
  anchor: Readonly<Ref<Vector | null>>
) {
  return computed(() => {
    const canvas = canvasRef.value
    if (!anchor.value || !canvas) return null
    const { x, y } = screenPoint(state, anchor.value)
    return {
      getBoundingClientRect: () => {
        const { left, top } = canvas.getBoundingClientRect()
        return new DOMRect(left + x, top + y)
      }
    }
  })
}
