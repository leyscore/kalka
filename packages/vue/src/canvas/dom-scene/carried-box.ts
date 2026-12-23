import { SELECTION_COLOR } from '@kalka/core/constants'
import type { CarriedLayers } from '@kalka/core/editor'
import { drawnLayers, type SceneGraph } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'
import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'
import { computeBounds } from '@kalka/scene-graph/geometry'

/** Above every artboard, whose stacking orders count up from the back of the page. */
const ON_TOP = String(2 ** 31 - 1)

/**
 * The box around the layers a drag carries. It lies in the world with them, so the frames of the
 * drag move it with them and paint nothing: an outline a layer in the overlay, painted again on
 * each frame, had the browser go through every artboard of the page each time.
 */
export class CarriedBox {
  private element: HTMLElement | null = null
  private ids: ReadonlySet<string> | null = null
  private zoom = 0

  sync(world: HTMLElement, carried: CarriedLayers | null, graph: SceneGraph, zoom: number): void {
    if (!carried) {
      this.element?.remove()
      this.element = null
      this.ids = null
      return
    }
    // The graph holds the layers still until the drop.
    if (carried.ids === this.ids && zoom === this.zoom) return
    this.ids = carried.ids
    this.zoom = zoom
    const { x, y, width, height } = computeBounds(
      [...carried.ids].flatMap((id) => {
        const layer = graph.getNode(id)
        return layer ? [getAxisAlignedWorldBounds(layer, drawnLayers(graph))] : []
      })
    )
    const element = this.element ?? world.ownerDocument.createElement('div')
    element.style.cssText =
      `position:absolute;left:${x}px;top:${y}px;width:${width}px;height:${height}px;` +
      `outline:${1 / zoom}px solid ${colorToCSS(SELECTION_COLOR)};z-index:${ON_TOP};pointer-events:none`
    if (!this.element) world.append(element)
    this.element = element
  }
}
