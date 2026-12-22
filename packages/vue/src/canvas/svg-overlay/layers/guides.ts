import { getGuideScreenSegment } from '@kalka/core/canvas'
import type { SceneNode } from '@kalka/scene-graph'
import { guideOwnersOnPage } from '@kalka/scene-graph/guides'

import { box, lineAt, nodesOf, type Axis } from '#vue/canvas/svg-overlay/draw'
import { measurementSegmentShapes } from '#vue/canvas/svg-overlay/layers/measurement'
import type { OverlayContext } from '#vue/canvas/svg-overlay/layers/selection'
import { css, type OverlayShape } from '#vue/canvas/svg-overlay/shapes'

const COLORS = {
  idle: css({ r: 0.85, g: 0.29, b: 0.2, a: 0.78 }),
  hovered: css({ r: 0.96, g: 0.4, b: 0.26, a: 1 }),
  selected: css({ r: 0.1, g: 0.45, b: 0.95, a: 1 })
}
const DRAG_DASH = [3, 4] as const

/** What guides need beyond the overlay context: the page they belong to and the view's size. */
export interface GuideViewportSize {
  /** The page shown; the graph's root when absent. */
  pageId?: string | null
  /** Screen pixels. */
  width: number
  /** Screen pixels. */
  height: number
}

/** A guide where it shows on screen: across the view on a page, across its frame on a frame. */
function guideShape(
  { graph, view }: OverlayContext,
  { width, height }: GuideViewportSize,
  owner: SceneNode,
  guide: { axis: Axis; position: number },
  stroke: string
): OverlayShape {
  const { x1, y1, x2, y2 } = getGuideScreenSegment(graph, owner, guide, { ...view, width, height })
  const paint = { stroke, strokeWidth: 1 }
  if (owner.type !== 'CANVAS') return { type: 'line', x1, y1, x2, y2, ...paint }
  // A page's guide is the outline of a box one pixel thick, which reads heavier than a frame's.
  const isUpright = guide.axis === 'x'
  const size = { width: isUpright ? 1 : x2 - x1, height: isUpright ? y2 - y1 : 1 }
  return box({ x: x1, y: y1, ...size }, paint)
}

/** The guide being dragged, which a frame's extends across the whole view with dashes. */
function draggedGuide(context: OverlayContext, size: GuideViewportSize): OverlayShape[] {
  const guide = context.overlays.guides?.preview
  if (!guide) return []
  return nodesOf(context.graph, [guide.ownerId]).flatMap((owner) => {
    const shape = guideShape(context, size, owner, guide, COLORS.selected)
    if (shape.type !== 'line') return [shape]
    const [at, length] = guide.axis === 'x' ? [shape.x1, size.height] : [shape.y1, size.width]
    const paint = { stroke: COLORS.selected, strokeWidth: 1, dash: DRAG_DASH }
    return [shape, lineAt(guide.axis, at, [0, length], paint)]
  })
}

/**
 * Ruler guides on the page and its frames: idle, hovered or selected, and the one being dragged
 * drawn at its preview position instead of where it was.
 */
export function guidesLayer(context: OverlayContext, size: GuideViewportSize): OverlayShape[] {
  const { graph, overlays } = context
  const page = graph.getNode(size.pageId ?? graph.rootId)
  if (!page) return []
  const { preview, selected, hovered } = overlays.guides ?? {}
  const shapes = guideOwnersOnPage(graph, page.id).flatMap((owner) =>
    owner.guides.flatMap((guide) => {
      const isGuide = (reference: typeof selected) =>
        reference?.ownerId === owner.id && reference.guideId === guide.id
      if (isGuide(preview?.source)) return []
      let color = isGuide(hovered) ? COLORS.hovered : COLORS.idle
      if (isGuide(selected)) color = COLORS.selected
      return [guideShape(context, size, owner, guide, color)]
    })
  )
  return [...shapes, ...draggedGuide(context, size)]
}

/** The distance from a guide being dragged to the layer it measures against. */
export function guideRedlineLayer({ overlays, view, measureText }: OverlayContext): OverlayShape[] {
  const redline = overlays.guides?.redline
  return redline ? measurementSegmentShapes(view, measureText, redline.segment) : []
}
