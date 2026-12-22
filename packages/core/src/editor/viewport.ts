import { clamp } from 'es-toolkit'

import type { SceneNode } from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'
import { computeBounds, computeAbsoluteBounds } from '@kalka/scene-graph/geometry'
import type { Rect, Size } from '@kalka/scene-graph/primitives'

import type { ViewportTransform } from '#core/geometry'
import { emitNavigationTrace } from '#core/profiler'

import type { EditorContext } from './types'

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

/** Space kept around what a view is fitted to, in canvas units. */
const FIT_PADDING = 80

/** The pan and zoom that fit `bounds` in a view of `width` by `height`, no closer than `maxZoom`. */
export function fitViewport(
  bounds: Rect,
  view: Size,
  maxZoom = 1
): { panX: number; panY: number; zoom: number } {
  const w = bounds.width + FIT_PADDING * 2
  const h = bounds.height + FIT_PADDING * 2
  const zoom = Math.min(view.width / w, view.height / h, maxZoom, 256)
  return {
    zoom,
    panX: (view.width - w * zoom) / 2 - bounds.x * zoom + FIT_PADDING * zoom,
    panY: (view.height - h * zoom) / 2 - bounds.y * zoom + FIT_PADDING * zoom
  }
}

/** How long an animated zoom (fit, zoom to selection, next frame) takes. */
const VIEWPORT_ANIMATION_MS = 280

export type ViewportMotion = { animate?: boolean }

function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function createViewportActions(ctx: EditorContext) {
  let animationFrame: number | null = null

  /** Any other viewport change wins over an animation still running. */
  function stopViewportAnimation() {
    if (animationFrame === null) return
    cancelAnimationFrame(animationFrame)
    animationFrame = null
  }

  function applyViewport(next: ViewportTransform) {
    const previous = currentViewport()
    ctx.state.zoom = next.zoom
    ctx.state.panX = next.panX
    ctx.state.panY = next.panY
    ctx.requestRepaint()
    emitViewportChanged(previous)
  }

  /**
   * Glides to `target`: the zoom changes at a steady rate and the view's centre travels with it, so
   * the move reads as one camera motion. Without a frame clock, or with reduced motion, it jumps.
   */
  function moveViewport(target: ViewportTransform, motion: ViewportMotion = {}) {
    stopViewportAnimation()
    if (!motion.animate || typeof requestAnimationFrame !== 'function' || prefersReducedMotion()) {
      applyViewport(target)
      return
    }
    const start = currentViewport()
    const { width, height } = ctx.getViewportSize()
    const from = {
      x: (width / 2 - start.panX) / start.zoom,
      y: (height / 2 - start.panY) / start.zoom
    }
    const to = {
      x: (width / 2 - target.panX) / target.zoom,
      y: (height / 2 - target.panY) / target.zoom
    }
    const startedAt = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - startedAt) / VIEWPORT_ANIMATION_MS)
      if (t >= 1) {
        animationFrame = null
        applyViewport(target)
        return
      }
      const eased = 1 - (1 - t) ** 3
      const zoom = start.zoom * (target.zoom / start.zoom) ** eased
      const x = from.x + (to.x - from.x) * eased
      const y = from.y + (to.y - from.y) * eased
      applyViewport({ zoom, panX: width / 2 - x * zoom, panY: height / 2 - y * zoom })
      animationFrame = requestAnimationFrame(step)
    }
    animationFrame = requestAnimationFrame(step)
  }

  function currentViewport() {
    return { panX: ctx.state.panX, panY: ctx.state.panY, zoom: ctx.state.zoom }
  }

  function emitViewportChanged(previous: ReturnType<typeof currentViewport>) {
    const next = currentViewport()
    if (next.panX !== previous.panX || next.panY !== previous.panY || next.zoom !== previous.zoom) {
      emitNavigationTrace('viewport:changed', {
        panX: next.panX,
        panY: next.panY,
        zoom: next.zoom,
        previousPanX: previous.panX,
        previousPanY: previous.panY,
        previousZoom: previous.zoom
      })
      ctx.emitEditorEvent('viewport:changed', next, previous)
    }
  }

  function screenToCanvas(sx: number, sy: number) {
    return {
      x: (sx - ctx.state.panX) / ctx.state.zoom,
      y: (sy - ctx.state.panY) / ctx.state.zoom
    }
  }

  function setZoomAroundPoint(level: number, centerX: number, centerY: number) {
    stopViewportAnimation()
    const previous = currentViewport()
    const newZoom = Math.max(0.02, Math.min(256, level))
    ctx.state.panX = centerX - (centerX - ctx.state.panX) * (newZoom / ctx.state.zoom)
    ctx.state.panY = centerY - (centerY - ctx.state.panY) * (newZoom / ctx.state.zoom)
    ctx.state.zoom = newZoom
    ctx.requestRepaint()
    emitViewportChanged(previous)
  }

  function applyZoom(delta: number, centerX: number, centerY: number) {
    const factor = clamp(Math.exp(-delta / WHEEL_PER_ZOOM_STEP), 0.75, 1.25)
    setZoomAroundPoint(ctx.state.zoom * factor, centerX, centerY)
  }

  function pan(dx: number, dy: number) {
    stopViewportAnimation()
    const previous = currentViewport()
    ctx.state.panX += dx
    ctx.state.panY += dy
    ctx.requestRepaint()
    emitViewportChanged(previous)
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
    const fitted = fitViewport(
      { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
      ctx.getViewportSize(),
      maxZoom
    )
    moveViewport(fitted, motion)
  }

  /** Put the world point (x, y) at the center of the viewport, at `zoom` (the current one by default). */
  function centerOn(x: number, y: number, zoom = ctx.state.zoom) {
    stopViewportAnimation()
    const previous = currentViewport()
    const { width, height } = ctx.getViewportSize()
    const nextZoom = Math.max(0.02, Math.min(256, zoom))
    const panX = width / 2 - x * nextZoom
    const panY = height / 2 - y * nextZoom
    // Remote cursors are finite but unbounded; a point that overflows leaves the view alone.
    if (!Number.isFinite(panX) || !Number.isFinite(panY)) return
    ctx.state.zoom = nextZoom
    ctx.state.panX = panX
    ctx.state.panY = panY
    ctx.requestRepaint()
    emitViewportChanged(previous)
  }

  function zoomToFit(motion: ViewportMotion = {}) {
    const nodes = ctx.graph.getChildren(ctx.state.currentPageId)
    if (nodes.length === 0) return

    const b = computeBounds(nodes)
    zoomToBounds(b.x, b.y, b.x + b.width, b.y + b.height, 1, motion)
  }

  function zoomToLevel(level: number) {
    const { width: viewW, height: viewH } = ctx.getViewportSize()
    const centerX = (-ctx.state.panX + viewW / 2) / ctx.state.zoom
    const centerY = (-ctx.state.panY + viewH / 2) / ctx.state.zoom

    stopViewportAnimation()
    const previous = currentViewport()
    ctx.state.zoom = Math.max(0.02, Math.min(256, level))
    // Keep the world point at the center of the viewport where it was.
    ctx.state.panX = viewW / 2 - centerX * ctx.state.zoom
    ctx.state.panY = viewH / 2 - centerY * ctx.state.zoom
    ctx.requestRepaint()
    emitViewportChanged(previous)
  }

  function zoomTo100() {
    zoomToLevel(1)
  }

  /**
   * Fits the selection in view. Figma's Shift+2 fills the view with it, so that command passes a
   * `maxZoom` above 100%; other callers keep the selection at its size or smaller.
   */
  function zoomToSelection(maxZoom = 1, motion: ViewportMotion = {}) {
    if (ctx.state.selectedIds.size === 0) return

    const nodes = [...ctx.state.selectedIds]
      .map((id) => ctx.graph.getNode(id))
      .filter((n): n is NonNullable<typeof n> => n != null)
    if (nodes.length === 0) return

    const b = computeAbsoluteBounds(nodes, (id) => ctx.graph.getAbsolutePosition(id))
    zoomToBounds(b.x, b.y, b.x + b.width, b.y + b.height, maxZoom, motion)
  }

  /**
   * Brings layers into view: pans to center them when they fit at the current zoom and are not
   * already visible, and zooms out to fit them only when they do not fit.
   */
  function revealNodes(nodeIds: readonly string[], margin = REVEAL_MARGIN) {
    const nodes = nodeIds.map((id) => ctx.graph.getNode(id)).filter((node) => node !== undefined)
    if (nodes.length === 0) return
    const bounds = computeBounds(nodes.map((node) => getAxisAlignedWorldBounds(node, ctx.graph)))
    const { width, height } = ctx.getViewportSize()
    const { zoom, panX, panY } = ctx.state
    const fits =
      bounds.width * zoom <= width - margin * 2 && bounds.height * zoom <= height - margin * 2
    if (!fits) {
      zoomToBounds(bounds.x, bounds.y, bounds.x + bounds.width, bounds.y + bounds.height)
      return
    }
    const left = bounds.x * zoom + panX
    const top = bounds.y * zoom + panY
    const right = left + bounds.width * zoom
    const bottom = top + bounds.height * zoom
    const visible =
      left >= margin && top >= margin && right <= width - margin && bottom <= height - margin
    if (visible) return
    pan(width / 2 - (left + right) / 2, height / 2 - (top + bottom) / 2)
  }

  /**
   * Figma's Zoom to next frame (N) and Zoom to previous frame (Shift+N): selects the top-level
   * frame after or before the one the selection is in, in the layers panel's order, and fits it
   * in view. Without one it starts from the first or the last.
   */
  function zoomToAdjacentFrame(step: 1 | -1, motion: ViewportMotion = {}): string | null {
    const pageId = ctx.state.currentPageId
    // The layers panel lists the topmost layer first.
    const frames = ctx.graph
      .getChildren(pageId)
      .filter((node) => node.visible && NAVIGABLE_FRAME_TYPES.has(node.type))
      .toReversed()
    if (frames.length === 0) return null
    const current = frames.findIndex(({ id }) =>
      [...ctx.state.selectedIds].some((selected) => ctx.graph.isDescendant(selected, id))
    )
    const first = step > 0 ? 0 : frames.length - 1
    const index = current === -1 ? first : (current + step + frames.length) % frames.length
    const frame = frames[index]
    ctx.setSelectedIds(new Set([frame.id]))
    const bounds = getAxisAlignedWorldBounds(frame, ctx.graph)
    zoomToBounds(bounds.x, bounds.y, bounds.x + bounds.width, bounds.y + bounds.height, 1, motion)
    return frame.id
  }

  return {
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
