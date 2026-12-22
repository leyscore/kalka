import { clamp } from 'es-toolkit'

import type { SceneNode } from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'
import { computeAbsoluteBounds, computeBounds } from '@kalka/scene-graph/geometry'
import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

import type { ViewportTransform } from '#core/geometry'
import { emitNavigationTrace } from '#core/profiler'

import type { EditorContext } from './types'
import { createViewportGlide } from './viewport/glide'

const MIN_ZOOM = 0.02
const MAX_ZOOM = 256

/** Space kept around what a view is fitted to, in canvas units. */
const FIT_PADDING = 80

/** How far the wheel turns to zoom by a factor of e; one event zooms by a quarter at most. */
const WHEEL_PER_ZOOM_STEP = 50

/** Space kept between revealed layers and the viewport edge. */
const REVEAL_MARGIN = 48

/** Top-level layers Figma's next and previous frame keys go through. */
const NAVIGABLE_FRAME_TYPES: ReadonlySet<SceneNode['type']> = new Set([
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'SECTION'
])

export type ViewportMotion = { animate?: boolean }

const clampZoom = (zoom: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom))

/** The pan and zoom that fit `bounds` in a view of `width` by `height`, no closer than `maxZoom`. */
export function fitViewport(bounds: Rect, view: Size, maxZoom = 1): ViewportTransform {
  const width = bounds.width + FIT_PADDING * 2
  const height = bounds.height + FIT_PADDING * 2
  const zoom = Math.min(view.width / width, view.height / height, maxZoom, MAX_ZOOM)
  return {
    zoom,
    panX: (view.width - width * zoom) / 2 - (bounds.x - FIT_PADDING) * zoom,
    panY: (view.height - height * zoom) / 2 - (bounds.y - FIT_PADDING) * zoom
  }
}

export function createViewportActions(ctx: EditorContext) {
  const viewport = (): ViewportTransform => ({
    panX: ctx.state.panX,
    panY: ctx.state.panY,
    zoom: ctx.state.zoom
  })

  function show(next: ViewportTransform) {
    const previous = viewport()
    ctx.state.panX = next.panX
    ctx.state.panY = next.panY
    ctx.state.zoom = next.zoom
    ctx.requestRepaint()
    const panned = next.panX !== previous.panX || next.panY !== previous.panY
    if (!panned && next.zoom === previous.zoom) return
    emitNavigationTrace('viewport:changed', {
      ...next,
      previousPanX: previous.panX,
      previousPanY: previous.panY,
      previousZoom: previous.zoom
    })
    ctx.emitEditorEvent('viewport:changed', next, previous)
  }

  const glide = createViewportGlide(show)

  /** Moves the view at once. Any glide still running gives way to it. */
  function jumpTo(next: ViewportTransform) {
    glide.stop()
    show(next)
  }

  function screenToCanvas(sx: number, sy: number): Vector {
    const { panX, panY, zoom } = ctx.state
    return { x: (sx - panX) / zoom, y: (sy - panY) / zoom }
  }

  /** Zooms with the canvas point under (centerX, centerY), in screen pixels, staying there. */
  function setZoomAroundPoint(level: number, centerX: number, centerY: number) {
    const { panX, panY, zoom: current } = ctx.state
    const zoom = clampZoom(level)
    const growth = zoom / current - 1
    jumpTo({
      zoom,
      panX: panX - (centerX - panX) * growth,
      panY: panY - (centerY - panY) * growth
    })
  }

  /** Zooms by a wheel or pinch `delta`, which one event can only take so far. */
  function applyZoom(delta: number, centerX: number, centerY: number) {
    const factor = clamp(Math.exp(-delta / WHEEL_PER_ZOOM_STEP), 0.75, 1.25)
    setZoomAroundPoint(ctx.state.zoom * factor, centerX, centerY)
  }

  function pan(dx: number, dy: number) {
    const { panX, panY, zoom } = ctx.state
    jumpTo({ panX: panX + dx, panY: panY + dy, zoom })
  }

  function fit(bounds: Rect, maxZoom: number, { animate }: ViewportMotion) {
    const view = ctx.getViewportSize()
    const target = fitViewport(bounds, view, maxZoom)
    if (animate) glide.start(viewport(), target, view)
    else jumpTo(target)
  }

  /** Fits the bounds in view, zooming in no further than `maxZoom` (100% by default). */
  function zoomToBounds(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    maxZoom = 1,
    motion: ViewportMotion = {}
  ) {
    fit({ x: minX, y: minY, width: maxX - minX, height: maxY - minY }, maxZoom, motion)
  }

  /** Put the world point (x, y) at the center of the viewport, at `zoom` (the current one by default). */
  function centerOn(x: number, y: number, zoom = ctx.state.zoom) {
    const view = ctx.getViewportSize()
    const level = clampZoom(zoom)
    const panX = view.width / 2 - x * level
    const panY = view.height / 2 - y * level
    glide.stop()
    // Remote cursors are finite but unbounded; a point that overflows leaves the view alone.
    if (Number.isFinite(panX) && Number.isFinite(panY)) show({ panX, panY, zoom: level })
  }

  function zoomToFit(motion: ViewportMotion = {}) {
    const layers = ctx.graph.getChildren(ctx.state.currentPageId)
    if (layers.length > 0) fit(computeBounds(layers), 1, motion)
  }

  /** Zooms to `level` with the middle of the view staying where it is. */
  function zoomToLevel(level: number) {
    const { width, height } = ctx.getViewportSize()
    setZoomAroundPoint(level, width / 2, height / 2)
  }

  const zoomTo100 = () => zoomToLevel(1)

  function layersOf(ids: Iterable<string>): SceneNode[] {
    return Array.from(ids, (id) => ctx.graph.getNode(id)).filter((node) => node !== undefined)
  }

  /**
   * Fits the selection in view. Figma's Shift+2 fills the view with it, so that command passes a
   * `maxZoom` above 100%; other callers keep the selection at its size or smaller.
   */
  function zoomToSelection(maxZoom = 1, motion: ViewportMotion = {}) {
    const selected = layersOf(ctx.state.selectedIds)
    if (selected.length === 0) return
    const bounds = computeAbsoluteBounds(selected, (id) => ctx.graph.getAbsolutePosition(id))
    fit(bounds, maxZoom, motion)
  }

  /**
   * Brings layers into view: pans to center them when they fit at the current zoom and are not
   * already visible, and zooms out to fit them only when they do not fit.
   */
  function revealNodes(nodeIds: readonly string[], margin = REVEAL_MARGIN) {
    const nodes = layersOf(nodeIds)
    if (nodes.length === 0) return
    const bounds = computeBounds(nodes.map((node) => getAxisAlignedWorldBounds(node, ctx.graph)))
    const view = ctx.getViewportSize()
    const { zoom, panX, panY } = ctx.state
    const width = bounds.width * zoom
    const height = bounds.height * zoom
    if (width > view.width - margin * 2 || height > view.height - margin * 2) {
      fit(bounds, 1, {})
      return
    }
    const left = bounds.x * zoom + panX
    const top = bounds.y * zoom + panY
    const visible =
      left >= margin &&
      top >= margin &&
      left + width <= view.width - margin &&
      top + height <= view.height - margin
    if (!visible) pan((view.width - width) / 2 - left, (view.height - height) / 2 - top)
  }

  /**
   * Figma's Zoom to next frame (N) and Zoom to previous frame (Shift+N): selects the top-level
   * frame after or before the one the selection is in, in the layers panel's order, and fits it
   * in view. Without one it starts from the first or the last.
   */
  function zoomToAdjacentFrame(step: 1 | -1, motion: ViewportMotion = {}): string | null {
    // The layers panel lists the topmost layer first.
    const frames = ctx.graph
      .getChildren(ctx.state.currentPageId)
      .filter((node) => node.visible && NAVIGABLE_FRAME_TYPES.has(node.type))
      .toReversed()
    const selected = [...ctx.state.selectedIds]
    const current = frames.findIndex((frame) =>
      selected.some((id) => ctx.graph.isDescendant(id, frame.id))
    )
    const next = current === -1 && step < 0 ? -1 : current + step
    const frame = frames.at(next % frames.length)
    if (!frame) return null
    ctx.setSelectedIds(new Set([frame.id]))
    fit(getAxisAlignedWorldBounds(frame, ctx.graph), 1, motion)
    return frame.id
  }

  return {
    /** The size of the canvas on screen. */
    getViewportSize: () => ctx.getViewportSize(),
    zoomToAdjacentFrame,
    revealNodes,
    screenToCanvas,
    setZoomAroundPoint,
    applyZoom,
    pan,
    zoomToBounds,
    centerOn,
    zoomToFit,
    zoomTo100,
    zoomToLevel,
    zoomToSelection
  }
}
