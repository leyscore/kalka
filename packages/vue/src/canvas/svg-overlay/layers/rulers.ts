import { getGuideScreenSegment, type RulerTheme } from '@kalka/core/canvas'
import { SELECTION_COLOR } from '@kalka/core/constants'
import { drawnLayers } from '@kalka/scene-graph'
import { getAbsolutePosition } from '@kalka/scene-graph/coordinate'
import { computeAbsoluteBounds } from '@kalka/scene-graph/geometry'
import Matrix from '@kalka/scene-graph/matrix'
import type { Color } from '@kalka/scene-graph/primitives'

import { box, lineAt, nodesOf, screenRect, type Axis } from '#vue/canvas/svg-overlay/draw'
import type { OverlayContext } from '#vue/canvas/svg-overlay/layers/selection'
import { DISTANCE_RED, READOUT, RULER_THICKNESS } from '#vue/canvas/svg-overlay/look'
import { css, WHITE, type OverlayShape } from '#vue/canvas/svg-overlay/shapes'

/** Screen pixels between two labels, at least roughly: steps are round numbers. */
const LABEL_SPACING = 100
/** Length of a tick, as a share of the ruler's thickness. */
const TICK = { labelled: 0.5, plain: 0.25 }
/** The badge at each end of the selection. Labels closer than its clearance make way for it. */
const BADGE = { height: 14, radius: 2, padding: 3, clearance: 30 }
const TEXT_BASELINE = 0.65
/** Strength of the band the selection spans. */
const SPAN_ALPHA = 0.16
const grey = (level: number): Color => ({ r: level, g: level, b: level, a: 1 })
/** Colors of the rulers when the app gives none. */
const DARK = { background: grey(0.14), tick: grey(0.4), text: grey(0.55) }

const BASELINE = RULER_THICKNESS * TEXT_BASELINE
const AXES = ['x', 'y'] as const
/** How many short ticks a labelled one is split into. */
const TICKS_PER_STEP = 5

export interface RulerContext extends OverlayContext {
  viewportSize: { width: number; height: number }
  theme?: RulerTheme | null
}

/** Where the selection starts and ends along a ruler, in screen pixels and as its labels read. */
interface Extent {
  from: number
  to: number
  labels: readonly [string, string]
}

/** World units between major ticks: 1, 2 or 5 times a power of ten, about 100px apart. */
export function rulerStep(zoom: number): number {
  const spacing = LABEL_SPACING / zoom
  const decade = 10 ** Math.floor(Math.log10(spacing))
  const multiple = [1, 2, 5].find((candidate) => spacing <= candidate * decade) ?? 10
  return multiple * decade
}

/** Shapes drawn around a point and turned to read upwards, as the left ruler's do. */
function upwards(x: number, y: number, children: OverlayShape[]): OverlayShape {
  const matrix = Matrix.multiply(Matrix.translated(x, y), Matrix.rotated(-Math.PI / 2))
  return { type: 'group', matrix, children }
}

/** A position's label just past its tick. */
function tickLabel(axis: Axis, at: number, text: string, fill: string): OverlayShape {
  const label = { type: 'text', text, fill, fontSize: READOUT.fontSize } as const
  return axis === 'x'
    ? { ...label, x: at + 2, y: BASELINE }
    : upwards(BASELINE, at, [{ ...label, x: 2, y: 3 }])
}

function ticks(
  { view, viewportSize }: RulerContext,
  axis: Axis,
  extent: Extent | null,
  colors: { tick: string; text: string }
): OverlayShape[] {
  const { zoom } = view
  const [pan, length] =
    axis === 'x' ? [view.panX, viewportSize.width] : [view.panY, viewportSize.height]
  const step = rulerStep(zoom)
  // Labels make way for the selection's own.
  const isCovered = (at: number) =>
    extent !== null &&
    Math.min(Math.abs(at - extent.from), Math.abs(at - extent.to)) < BADGE.clearance
  const shapes: OverlayShape[] = []
  const last = (length - pan) / zoom
  const paint = { stroke: colors.tick, strokeWidth: 1 }
  for (let major = Math.floor(-pan / zoom / step) * step; major <= last; major += step) {
    for (let part = 0; part < TICKS_PER_STEP; part++) {
      const position = major + (part * step) / TICKS_PER_STEP
      const at = position * zoom + pan
      if (at < RULER_THICKNESS || position > last) continue
      const size = RULER_THICKNESS * (part === 0 ? TICK.labelled : TICK.plain)
      shapes.push(lineAt(axis, at, [RULER_THICKNESS - size, RULER_THICKNESS], paint))
      if (part === 0 && !isCovered(at))
        shapes.push(tickLabel(axis, at, String(Math.round(position)), colors.text))
    }
  }
  return shapes
}

/** An end of the selection, as a badge centred on it. */
function badge({ measureText }: RulerContext, axis: Axis, at: number, text: string): OverlayShape {
  const width = measureText(text, READOUT.fontSize) + BADGE.padding * 2
  const height = BADGE.height
  const onTop = axis === 'x'
  const [x, y] = onTop
    ? [at - width / 2, (RULER_THICKNESS - height) / 2]
    : [-width / 2, -height / 2]
  const shapes: OverlayShape[] = [
    box({ x, y, width, height }, { rx: BADGE.radius, fill: css(SELECTION_COLOR) }),
    {
      type: 'text',
      x: x + BADGE.padding,
      y: onTop ? BASELINE : height / 2 - 3,
      text,
      fill: WHITE,
      fontSize: READOUT.fontSize
    }
  ]
  return onTop ? { type: 'group', children: shapes } : upwards(RULER_THICKNESS / 2, at, shapes)
}

/** The part of a ruler the selection spans, and a badge at either end. */
function extentShapes(context: RulerContext, axis: Axis, extent: Extent) {
  const from = Math.max(RULER_THICKNESS, extent.from)
  const length = Math.max(0, extent.to - from)
  const band =
    axis === 'x'
      ? { x: from, y: 0, width: length, height: RULER_THICKNESS }
      : { x: 0, y: from, width: RULER_THICKNESS, height: length }
  return {
    band: box(band, { fill: css(SELECTION_COLOR, SPAN_ALPHA) }),
    badges: [
      badge(context, axis, from, extent.labels[0]),
      badge(context, axis, extent.to, extent.labels[1])
    ]
  }
}

function selectionExtents({ graph, view, selectedIds }: RulerContext): Record<Axis, Extent> | null {
  const nodes = nodesOf(graph, selectedIds)
  if (nodes.length === 0) return null
  const drawn = drawnLayers(graph)
  const bounds = computeAbsoluteBounds(nodes, (id) => {
    const node = graph.getNode(id)
    return node ? getAbsolutePosition(node, drawn) : { x: 0, y: 0 }
  })
  const shown = screenRect(view, bounds)
  const extent = (axis: Axis, size: 'width' | 'height'): Extent => ({
    from: shown[axis],
    to: shown[axis] + shown[size],
    labels: [String(Math.round(bounds[axis])), String(Math.round(bounds[axis] + bounds[size]))]
  })
  return { x: extent('x', 'width'), y: extent('y', 'height') }
}

/** The positions of the guide being dragged, or else of the selected and the hovered one. */
function guidePositions({ graph, overlays, view, viewportSize }: RulerContext): OverlayShape[] {
  const { preview, selected, hovered } = overlays.guides ?? {}
  const isSame = selected?.ownerId === hovered?.ownerId && selected?.guideId === hovered?.guideId
  const marked = [selected, isSame ? null : hovered].flatMap((reference) =>
    nodesOf(graph, [reference?.ownerId]).flatMap((owner) =>
      owner.guides
        .filter(({ id }) => id === reference?.guideId)
        .map(({ axis, position }) => ({ ownerId: owner.id, axis, position }))
    )
  )
  const fill = css(DISTANCE_RED, 1)
  return (preview ? [preview] : marked).flatMap((guide) =>
    nodesOf(graph, [guide.ownerId]).map((owner): OverlayShape => {
      const { x1, y1 } = getGuideScreenSegment(graph, owner, guide, { ...view, ...viewportSize })
      const text = String(Math.round(guide.position * 100) / 100)
      if (guide.axis === 'y') return tickLabel('y', y1, text, fill)
      const place = { x: x1, y: BASELINE, anchor: 'middle' } as const
      return { type: 'text', text, fill, fontSize: READOUT.fontSize, ...place }
    })
  )
}

/** The rulers along the top and left edges, with the selection's extent and guide positions. */
export function rulersLayer(context: RulerContext): OverlayShape[] {
  const { viewportSize, theme } = context
  const { width, height } = viewportSize
  if (width === 0 || height === 0) return []
  const background = { fill: css(theme?.background ?? DARK.background, 1) }
  const colors = {
    tick: css(theme?.tick ?? DARK.tick),
    text: css(theme?.text ?? DARK.text)
  }
  const extents = selectionExtents(context)
  const marks = extents ? AXES.map((axis) => extentShapes(context, axis, extents[axis])) : []
  const corner = { x: 0, y: 0, width: RULER_THICKNESS, height: RULER_THICKNESS }
  return [
    box({ ...corner, width }, background),
    box({ ...corner, y: RULER_THICKNESS, height: height - RULER_THICKNESS }, background),
    ...AXES.flatMap((axis) => ticks(context, axis, extents?.[axis] ?? null, colors)),
    ...marks.map(({ band }) => band),
    ...marks.flatMap(({ badges }) => badges),
    // The corner covers both rulers' ends.
    box(corner, background),
    ...guidePositions(context)
  ]
}
