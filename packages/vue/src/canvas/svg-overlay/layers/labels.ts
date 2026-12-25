import {
  canvasLabelForeground,
  frameLabelPlacement,
  labelLayout,
  labelsShownAt,
  labelScreenMatrix,
  labelTransform,
  labelViewport,
  resolveFillColor,
  type LabelCache,
  type LabelLayout
} from '@kalka/core/canvas'
import { SELECTION_COLOR } from '@kalka/core/constants'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { WHITE } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import { viewOf } from '#vue/canvas/svg-overlay/draw'
import type { OverlayContext } from '#vue/canvas/svg-overlay/layers/selection'
import { COMPONENT_PURPLE } from '#vue/canvas/svg-overlay/look'
import { css, type MeasureText, type OverlayShape } from '#vue/canvas/svg-overlay/shapes'

const TITLE_RADIUS = 5

/** Opacity of the name of a frame that is neither selected nor under the pointer. */
const FRAME_TITLE_MUTED_ALPHA = 0.5
const SECTION_FALLBACK: Color = { r: 0.37, g: 0.37, b: 0.37, a: 1 }

export interface LabelContext extends OverlayContext {
  labels: LabelCache
  viewportSize: { width: number; height: number }
}

/**
 * The part of the page in view, in world units, widened by how far labels reach. It takes in what
 * the view of the layers a drag leaves behind shows too.
 */
function visibleWorld({ view, held, viewportSize }: LabelContext) {
  const { zoom } = view
  const views = held && held.ids.size > 0 ? [view, held.view] : [view]
  const xs = views.map(({ panX }) => -panX / zoom)
  const ys = views.map(({ panY }) => -panY / zoom)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  const viewport = {
    x,
    y,
    w: Math.max(...xs) - x + viewportSize.width / zoom,
    h: Math.max(...ys) - y + viewportSize.height / zoom
  }
  return labelViewport(viewport, zoom)
}

/** `text` cut with an ellipsis to fit `maxWidth`, measured as the overlay draws it. */
export function ellipsize(
  measure: MeasureText,
  text: string,
  fontSize: number,
  fontWeight: number,
  maxWidth: number
): string {
  if (maxWidth <= 0) return ''
  if (measure(text, fontSize, fontWeight) <= maxWidth) return text
  const ellipsis = '…'
  // Where not even one character fits before the ellipsis, the label shows nothing, as in Skia.
  let end = text.length
  while (end > 0 && measure(text.slice(0, end) + ellipsis, fontSize, fontWeight) > maxWidth) end--
  return end > 0 ? text.slice(0, end) + ellipsis : ''
}

function labelText(
  context: LabelContext,
  text: string,
  layout: Pick<LabelLayout, 'text' | 'fontSize' | 'fontWeight' | 'maxTextWidth'>,
  color: string
): OverlayShape {
  return {
    type: 'text',
    x: layout.text.x,
    y: layout.text.y,
    baseline: 'top',
    text: ellipsize(
      context.measureText,
      text,
      layout.fontSize,
      layout.fontWeight,
      layout.maxTextWidth
    ),
    fill: color,
    fontSize: layout.fontSize,
    fontWeight: layout.fontWeight
  }
}

/**
 * Titles of the frames that sit directly on the page or in a section. Selecting or hovering a frame
 * gives its title the selection color.
 */
export function frameTitlesLayer(context: LabelContext): OverlayShape[] {
  const { graph, view, overlays, selectedIds } = context
  const muted = css(canvasLabelForeground(context.pageColor ?? WHITE), FRAME_TITLE_MUTED_ALPHA)
  const shapes: OverlayShape[] = []
  if (!labelsShownAt('frame', view.zoom)) return shapes
  for (const { node } of context.labels.getFrames(
    graph,
    visibleWorld(context),
    overlays.rotationPreview
  )) {
    const placement = frameLabelPlacement(node, graph, overlays.rotationPreview)
    const layout = labelLayout('frame', { screenWidth: placement.width * view.zoom })
    if (!layout) continue
    const highlighted = selectedIds.has(node.id) || overlays.hoveredNodeId === node.id
    shapes.push({
      type: 'group',
      matrix: labelScreenMatrix(placement, viewOf(context, node)),
      children: [labelText(context, node.name, layout, highlighted ? css(SELECTION_COLOR) : muted)]
    })
  }
  return shapes
}

function sectionColors(context: LabelContext, graph: SceneGraph, node: SceneNode) {
  const fill = node.fills.at(0)
  const background = fill?.visible
    ? resolveFillColor(fill, 0, node, graph, 'srgb')
    : SECTION_FALLBACK
  const foreground = canvasLabelForeground(background, context.pageColor ?? WHITE)
  return { background, foreground }
}

/** A section's title: a rounded tag above it, or inside its corner when it is nested. */
export function sectionTitlesLayer(context: LabelContext): OverlayShape[] {
  const { graph, view, overlays } = context
  const shapes: OverlayShape[] = []
  for (const { node, nested } of context.labels.getSections(
    graph,
    visibleWorld(context),
    overlays.rotationPreview
  )) {
    const room = { screenWidth: node.width * view.zoom, inside: nested }
    const measured = labelLayout('section', room)
    if (!measured) continue
    const width = context.measureText(node.name, measured.fontSize, measured.fontWeight)
    const text = { width, height: measured.fontSize }
    const layout = labelLayout('section', { ...room, text })
    if (!layout) continue
    const { background, foreground } = sectionColors(context, graph, node)
    const { x, y, width: w, height: h } = layout.bounds
    const tag = { type: 'rect', x, y, width: w, height: h, rx: TITLE_RADIUS } as const
    shapes.push({
      type: 'group',
      matrix: labelScreenMatrix(
        labelTransform(node, graph, overlays.rotationPreview),
        viewOf(context, node)
      ),
      children: [
        { ...tag, fill: css(background) },
        ...(overlays.hoveredNodeId === node.id ? [{ ...tag, fill: css(foreground, 0.08) }] : []),
        { ...tag, stroke: css(foreground, 0.22), strokeWidth: 1 },
        labelText(context, node.name, layout, css(foreground))
      ]
    })
  }
  return shapes
}

function diamond(cx: number, cy: number, radius: number): number[] {
  return [cx, cy - radius, cx + radius, cy, cx, cy + radius, cx - radius, cy]
}

/** A component's name with its diamond, four small ones for a component set. */
export function componentLabelsLayer(context: LabelContext): OverlayShape[] {
  const { graph, view, overlays } = context
  const color = css(COMPONENT_PURPLE)
  const shapes: OverlayShape[] = []
  for (const { node, inside } of context.labels.getComponents(
    graph,
    visibleWorld(context),
    overlays.rotationPreview
  )) {
    const layout = labelLayout('component', { screenWidth: node.width * view.zoom, inside })
    if (!layout?.icon) continue
    const size = layout.icon.width
    const cx = layout.icon.x + size / 2
    const cy = layout.icon.y + size / 2
    const radius = size / 2
    const icons: OverlayShape[] =
      node.type === 'COMPONENT_SET'
        ? [
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1]
          ].map(([dx, dy]) => {
            const small = radius * 0.45
            const gap = radius * 0.2
            return {
              type: 'polygon',
              points: diamond(cx + dx * (small + gap), cy + dy * (small + gap), small),
              fill: color
            }
          })
        : [{ type: 'polygon', points: diamond(cx, cy, radius), fill: color }]
    shapes.push({
      type: 'group',
      matrix: labelScreenMatrix(
        labelTransform(node, graph, overlays.rotationPreview),
        viewOf(context, node)
      ),
      children: [...icons, labelText(context, node.name, layout, color)]
    })
  }
  return shapes
}
