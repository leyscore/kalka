import { kebabCase } from 'es-toolkit/string'

import type { Rect } from '@kalka/scene-graph/primitives'
import type { RasterDocument } from '@kalka/vue'

import { laidOut, pageImage, SVG_ADDRESS } from '../in-page'

/** Marks an element that moves, so each frame can say how it looks then. */
const MOVES_ATTR = 'data-kalka-moves'
/** Where each frame puts its own rules in the drawing. */
const RULES_PLACE = '/*kalka-frame*/'
/** What a keyframe says besides the properties it sets. */
const TIMING = new Set(['offset', 'computedOffset', 'easing', 'composite'])

/** An element, or a pseudo-element of it, and what its animations change. */
interface Moving {
  element: Element
  pseudo: string | null
  properties: Set<string>
}

/** A property as CSS writes it, from its name in a keyframe. */
function propertyName(name: string): string {
  if (name.startsWith('--')) return name
  return name === 'cssOffset' ? 'offset' : kebabCase(name)
}

/** What moves in a page, each thing once however many animations it has. */
function movingParts(animations: readonly Animation[]): Moving[] {
  const parts: Moving[] = []
  for (const { effect } of animations) {
    if (!(effect && 'getKeyframes' in effect)) continue
    const { target, pseudoElement: pseudo } = effect as KeyframeEffect
    if (!target) continue
    let part = parts.find((known) => known.element === target && known.pseudo === pseudo)
    if (!part) parts.push((part = { element: target, pseudo, properties: new Set() }))
    for (const keyframe of (effect as KeyframeEffect).getKeyframes())
      for (const name of Object.keys(keyframe))
        if (!TIMING.has(name)) part.properties.add(propertyName(name))
  }
  return parts
}

/** The rules that hold each moving thing as the page shows it now. */
function heldRules(page: Document, parts: readonly Moving[]): string {
  return parts
    .map(({ element, pseudo, properties }, index) => {
      const style = page.defaultView?.getComputedStyle(element, pseudo)
      const held = [...properties].map(
        (property) => `${property}:${style?.getPropertyValue(property) ?? ''}!important`
      )
      const rule = ['animation:none!important', ...held].join(';')
      return `[${MOVES_ATTR}~="${index}"]${pseudo ?? ''}{${rule}}`
    })
    .join('')
}

/** Draws a page as it is a number of milliseconds after it opened. */
export type DrawFrame = (time: number, context: CanvasRenderingContext2D) => Promise<void>

/**
 * Lays an animated page out and gives `use` what draws it at any time. The browser works out each
 * frame: the page's own clock is stopped, set to the time asked for and read, so presets, keys and
 * CSS written by hand all show as they play. Null for a page that cannot be drawn in an image.
 */
export function withFrames<T>(
  page: RasterDocument,
  /** The part of the page to draw, over the whole canvas. */
  part: Rect,
  use: (draw: DrawFrame) => Promise<T>
): Promise<T | null> {
  return laidOut(page, async (laid) => {
    await laid.fonts.ready
    // What follows scrolling has no time to be set to, and stays as the page opens.
    const animations = laid
      .getAnimations()
      .filter(({ timeline }) => timeline instanceof (laid.defaultView ?? window).DocumentTimeline)
    for (const animation of animations) animation.pause()
    const parts = movingParts(animations)
    parts.forEach(({ element }, index) => {
      const marks = [element.getAttribute(MOVES_ATTR), index].filter((mark) => mark !== null)
      element.setAttribute(MOVES_ATTR, marks.join(' '))
    })

    const rules = laid.createElement('style')
    rules.textContent = RULES_PLACE
    laid.body.append(rules)
    const svg = pageImage(laid, page.width, page.height)
    rules.remove()
    if (!svg) return null
    // Only the rules change between frames, so the rest is encoded once.
    const [before = '', after = ''] = svg.split(RULES_PLACE).map(encodeURIComponent)

    return use(async (time, context) => {
      for (const animation of animations) animation.currentTime = time
      const image = new Image()
      const held = encodeURIComponent(heldRules(laid, parts))
      // From a `blob:` address, the canvas could no longer be read.
      image.src = SVG_ADDRESS + before + held + after
      await image.decode()
      const { width, height } = context.canvas
      context.fillStyle = 'white'
      context.fillRect(0, 0, width, height)
      const across = width / part.width
      const down = height / part.height
      context.drawImage(
        image,
        -part.x * across,
        -part.y * down,
        page.width * across,
        page.height * down
      )
    })
  })
}
