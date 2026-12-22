import { tryOnScopeDispose, useEventListener } from '@vueuse/core'
import { watch, type Ref } from 'vue'

import type { Rect } from '@kalka/scene-graph/primitives'

/** The floating UI there is, such as the toolbar, which marks itself for overlays to avoid. */
const floatingUI = () => Array.from(document.querySelectorAll('[data-canvas-obstacle]'))

/** Boxes of elements in the canvas's own CSS pixels, without those that show nothing. */
function boxesOver(canvas: HTMLElement, elements: readonly Element[]): Rect[] {
  const origin = canvas.getBoundingClientRect()
  return elements
    .map((element) => element.getBoundingClientRect())
    .filter(({ width, height }) => width > 0 && height > 0)
    .map(({ left, top, width, height }) => ({
      x: left - origin.left,
      y: top - origin.top,
      width,
      height
    }))
}

export function canvasOverlayObstacles(canvas: HTMLElement | null): Rect[] {
  return canvas ? boxesOver(canvas, floatingUI()) : []
}

/**
 * The obstacles over a canvas, read again only when they may have moved: when the floating UI
 * marked as obstacles is not the same elements, or the canvas or one of them changed size.
 * Reading element boxes forces a layout, which the overlay would otherwise pay on every frame
 * of a gesture.
 */
export function useCanvasOverlayObstacles(canvas: Ref<HTMLElement | null>): () => Rect[] {
  let cached: Rect[] | null = null
  let elements: Element[] = []
  const invalidate = () => {
    cached = null
  }
  // One observer for the canvas and the obstacles it last found; the obstacles change rarely.
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(invalidate)
  const observe = (box: HTMLElement | null) => {
    if (!sizes) return
    sizes.disconnect()
    for (const element of [box, ...elements]) if (element) sizes.observe(element)
  }
  watch(canvas, observe, { immediate: true })
  useEventListener('resize', invalidate)
  tryOnScopeDispose(() => sizes?.disconnect())
  return () => {
    const current = floatingUI()
    const isSame = current.every((element, place) => element === elements[place])
    if (!isSame || current.length !== elements.length) {
      elements = current
      observe(canvas.value)
      cached = null
    }
    cached ??= canvas.value ? boxesOver(canvas.value, elements) : []
    return cached
  }
}
