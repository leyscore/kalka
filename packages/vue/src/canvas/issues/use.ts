import { useEventListener } from '@vueuse/core'
import { computed, onScopeDispose, shallowRef, type Ref } from 'vue'

import type { PlacedIssueMarker } from '@kalka/core/canvas'
import type { Editor } from '@kalka/core/editor'

import { getPointerCoords } from '#vue/shared/input/geometry'

export interface CanvasIssueMarkerOptions {
  /** The marker at a point of the canvas element, in CSS pixels; `useCanvas()` gives this. */
  hitTest: (screenX: number, screenY: number) => PlacedIssueMarker | null
  /** The pointer went onto a marker, or off every one. */
  onHover?: (marker: PlacedIssueMarker | null) => void
  /** A marker was clicked with the main button. */
  onActivate?: (marker: PlacedIssueMarker, event: MouseEvent) => void
}

/**
 * The pointer on the issue markers drawn over the canvas. It hears of a press before the tools do,
 * so that a click on a marker selects and draws nothing. When the view moves no marker is hovered:
 * the next frame places them again.
 */
export function useCanvasIssueMarkers(
  canvasRef: Readonly<Ref<HTMLCanvasElement | null>>,
  editor: Editor,
  { hitTest, onHover, onActivate }: CanvasIssueMarkerOptions
) {
  const hoveredMarker = shallowRef<PlacedIssueMarker | null>(null)
  /** The marker whose details a click closed, until the pointer moves to another one. */
  const dismissedKey = shallowRef<string | null>(null)

  function hover(marker: PlacedIssueMarker | null) {
    const shown = hoveredMarker.value
    if (marker?.key !== shown?.key) dismissedKey.value = null
    else if (marker?.count === shown?.count) return
    hoveredMarker.value = marker
    editor.setHoveredIssueMarker(marker?.key ?? null)
    onHover?.(marker)
  }

  function markerUnder(event: MouseEvent): PlacedIssueMarker | null {
    const { sx, sy } = getPointerCoords(event, canvasRef.value, editor)
    return hitTest(sx, sy)
  }

  useEventListener(
    canvasRef,
    'mousemove',
    (event) => {
      // A drag passes over markers.
      const marker = event.buttons === 0 ? markerUnder(event) : null
      hover(marker)
      if (!marker) return
      editor.setHoveredNode(null)
      event.stopImmediatePropagation()
    },
    { capture: true }
  )
  useEventListener(
    canvasRef,
    'mousedown',
    (event) => {
      const marker = event.button === 0 ? markerUnder(event) : null
      if (!marker) return
      event.preventDefault()
      event.stopImmediatePropagation()
      dismissedKey.value = marker.key
      onActivate?.(marker, event)
    },
    { capture: true }
  )

  const leave = () => hover(null)
  useEventListener(canvasRef, 'mouseleave', leave)
  const stops = (['viewport:changed', 'page:changed'] as const).map((event) =>
    editor.onEditorEvent(event, leave)
  )
  onScopeDispose(() => {
    for (const stop of stops) stop()
    if (hoveredMarker.value) editor.setHoveredIssueMarker(null)
  })

  return {
    hoveredMarker,
    /**
     * What the details popover is about; a click on the marker closes it until another is hovered.
     */
    detailMarker: computed(() => {
      const marker = hoveredMarker.value
      return marker?.key === dismissedKey.value ? null : marker
    }),
    cursor: computed(() => (hoveredMarker.value ? 'pointer' : null))
  }
}
