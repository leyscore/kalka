import { useEventListener } from '@vueuse/core'
import { computed, shallowRef, type Ref } from 'vue'

import type { Vector } from '@kalka/scene-graph/primitives'

import type { ToolbarEdge } from '@/app/shell/workspace/layout'
import { nearestEdge } from '@/components/Toolbar/edge'

/** How far the pointer goes before a press on the grip is a drag. */
const DRAG_THRESHOLD = 4

interface EdgeDragOptions {
  /** The toolbar, whose parent is the canvas area it can land around. */
  dock: Readonly<Ref<HTMLElement | null>>
  edge: () => ToolbarEdge
  onDrop: (edge: ToolbarEdge) => void
}

interface EdgeDrag {
  pointerId: number
  from: Vector
  by: Vector
  /** Past the threshold, so the toolbar follows the pointer. */
  moving: boolean
  target: ToolbarEdge
}

/**
 * Dragging the toolbar by its grip: it follows the pointer, and letting go puts it on the canvas
 * edge nearest the pointer. Escape leaves it where it was.
 */
export function useEdgeDrag({ dock, edge, onDrop }: EdgeDragOptions) {
  const drag = shallowRef<EdgeDrag | null>(null)
  const dragging = computed(() => drag.value?.moving === true)

  function onPointerdown(event: PointerEvent) {
    if (event.button !== 0) return
    const { clientX: x, clientY: y, pointerId, currentTarget } = event
    drag.value = { pointerId, from: { x, y }, by: { x: 0, y: 0 }, moving: false, target: edge() }
    if (currentTarget instanceof HTMLElement) currentTarget.setPointerCapture(pointerId)
    event.preventDefault()
  }

  function onPointermove({ pointerId, clientX, clientY }: PointerEvent) {
    const current = drag.value
    if (current?.pointerId !== pointerId) return
    const by = { x: clientX - current.from.x, y: clientY - current.from.y }
    if (!current.moving && Math.hypot(by.x, by.y) < DRAG_THRESHOLD) return
    const area = dock.value?.parentElement?.getBoundingClientRect()
    const target = area ? nearestEdge(area, clientX, clientY) : current.target
    drag.value = { ...current, by, moving: true, target }
  }

  function onPointerup() {
    const dropped = drag.value
    drag.value = null
    if (dropped?.moving && dropped.target !== edge()) onDrop(dropped.target)
  }

  function cancel() {
    drag.value = null
  }

  useEventListener('keydown', (event: KeyboardEvent) => {
    if (!dragging.value || event.code !== 'Escape') return
    event.stopPropagation()
    cancel()
  })

  return {
    dragging,
    /** The edge the toolbar would land on. */
    target: computed(() => drag.value?.target),
    /** Carries the toolbar along with the pointer. */
    carried: computed(() => {
      if (!drag.value?.moving) return undefined
      const { x, y } = drag.value.by
      return { transform: `translate(${x}px, ${y}px)` }
    }),
    gripListeners: { onPointerdown, onPointermove, onPointerup, onPointercancel: cancel }
  }
}
