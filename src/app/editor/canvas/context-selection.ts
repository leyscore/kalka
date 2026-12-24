import type { Ref } from 'vue'

import { hitTestGuides } from '@kalka/core/canvas'
import type { SceneNode } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'

/** The layer whose name label, as the overlay draws it, is at a canvas point. */
export type CanvasLabelHit = (cx: number, cy: number) => SceneNode | null

/** Selects what a right-click is on, so the canvas menu acts on it. */
export function createCanvasContextSelection(
  canvasRef: Ref<HTMLCanvasElement | null>,
  store: EditorStore,
  labelAt: CanvasLabelHit = () => null
) {
  function isOnSelection(x: number, y: number): boolean {
    const { graph, state } = store
    return [...state.selectedIds].some((id) => {
      const node = graph.getNode(id)
      if (!node || node.type === 'CANVAS') return false
      const box = graph.getAbsoluteBounds(id)
      const [across, down] = [x - box.x, y - box.y]
      return across >= 0 && across <= box.width && down >= 0 && down <= box.height
    })
  }

  function selectAtContextPoint({ clientX, clientY }: MouseEvent) {
    const area = canvasRef.value?.getBoundingClientRect()
    if (!area) return
    const [sx, sy] = [clientX - area.left, clientY - area.top]
    const { graph, state } = store
    const { panX, panY, zoom, currentPageId: pageId } = state
    const { width, height } = area
    const view = { pageId, panX, panY, zoom, width, height }
    const guide = hitTestGuides(graph, view, { x: sx, y: sy })
    store.setSelectedGuide(guide && { ownerId: guide.ownerId, guideId: guide.guideId })
    if (guide) return

    const { x, y } = store.screenToCanvas(sx, sy)
    // As in Figma, a right-click on the selection keeps it, even over a layer inside it.
    if (isOnSelection(x, y)) return
    // A frame's, section's or component's name above it stands for that layer, as it does for a
    // left click.
    const named = labelAt(x, y)
    if (named) store.select([named.id])
    else store.selectAtPoint(x, y)
  }

  return { selectAtContextPoint }
}
