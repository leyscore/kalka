import { useEventListener } from '@vueuse/core'
import { computed, onScopeDispose, shallowRef, type Ref } from 'vue'

import type { PlacedIssueMarker } from '@kalka/core/canvas'
import type { Editor } from '@kalka/core/editor'

import { getPointerCoords } from '#vue/shared/input/geometry'

export interface CanvasIssueMarkerOptions {
  /** Marker under a point in canvas-element CSS pixels; `useCanvas()` returns one. */
  hitTest: (screenX: number, screenY: number) => PlacedIssueMarker | null
  /** Called when the pointer enters, moves between, or leaves markers. */
  onHover?: (marker: PlacedIssueMarker | null) => void
  /** Called on a primary click on a marker; the click never reaches selection or tools. */
  onActivate?: (marker: PlacedIssueMarker, event: MouseEvent) => void
}

/**
 * Makes design issue markers on an overlay canvas hoverable and clickable.
 *
 * Listeners run in the capture phase so a marker click is consumed before canvas input starts a
 * selection, marquee or drag. The hovered marker is cleared when the viewport moves, because the
 * marker layout it refers to is replaced on the next frame.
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
  onScopeDispose(editor.onEditorEvent('viewport:changed', leave))
  onScopeDispose(editor.onEditorEvent('page:changed', leave))
  onScopeDispose(() => {
    if (hoveredMarker.value) editor.setHoveredIssueMarker(null)
  })

  return {
    hoveredMarker,
    /** The hovered marker unless a click dismissed its details. */
    detailMarker: computed(() => {
      const marker = hoveredMarker.value
      return marker?.key === dismissedKey.value ? null : marker
    }),
    cursor: computed(() => (hoveredMarker.value ? 'pointer' : null))
  }
}
