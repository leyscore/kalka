import { tagForNode } from '@kalka/dom-css/export'
import { drawsImage, imageDescription, type NodeType, type SceneNode } from '@kalka/scene-graph'

import { layersIn, type Place } from '#core/lint/place'
import { orderAsRead } from '#core/lint/reading-order'
import type { Rule } from '#core/lint/types'
import { nameWords } from '#core/lint/utils'

import { numberOption } from './options'

const CONTROL_NAMES =
  'action btn button checkbox chip close cta dismiss dropdown input link menu radio select switch tab tag toggle'.split(
    ' '
  )
const CONTROL_WORDS = new Set(CONTROL_NAMES.flatMap((word) => [word, `${word}s`]))
/** Rules out most names before their words are told apart. */
const MAY_NAME_CONTROL = new RegExp(CONTROL_NAMES.join('|'), 'i')

function namesControl({ name }: SceneNode): boolean {
  return MAY_NAME_CONTROL.test(name) && nameWords(name).some((word) => CONTROL_WORDS.has(word))
}

/** A control inside another, such as a button's icon, is pressed as part of it. */
function isInControl(place: Place | null): boolean {
  for (let around = place; around; around = around.outer)
    if (namesControl(around.holder)) return true
  return false
}

const PRESSED: readonly NodeType[] = ['COMPONENT', 'ELLIPSE', 'FRAME', 'INSTANCE', 'RECTANGLE']
const HOLDERS: readonly NodeType[] = ['COMPONENT', 'FRAME']

export const touchTargetSize: Rule = {
  meta: {
    id: 'touch-target-size',
    category: 'accessibility',
    description:
      'Interactive elements should be large enough to tap (44×44px, or 24×24px for WCAG AA)'
  },
  severity: 'warning',
  // The WCAG 2.2 AA size; Strict and Accessibility hold controls to the rule's own, AAA.
  presetOptions: { recommended: { minSize: 24 } },
  types: PRESSED,
  check(layer, place, _system, options) {
    const { width, height } = layer
    const minSize = numberOption(options, 'minSize', 44)
    if (width >= minSize && height >= minSize) return null
    if (!namesControl(layer) || isInControl(place)) return null
    return {
      message: `Touch target too small: ${width}×${height}px`,
      suggest: `Resize to at least ${minSize}×${minSize}px or add padding`,
      data: { width, height, minSize }
    }
  }
}

/** A finger covers about this much, so a control as wide is hit whatever is beside it. */
const FINGER = 44
/** Controls that are one strip on purpose. */
const STRIP_WORDS = new Set(['segment', 'segmented', 'segments', 'tab', 'tabs'])

/** How far apart two boxes beside or above each other are, unless both are wide enough there. */
function gapToMiss(a: SceneNode, b: SceneNode): number | null {
  const between = (start: 'x' | 'y', length: 'width' | 'height') => {
    const [first, second] = a[start] <= b[start] ? [a, b] : [b, a]
    return second[start] - first[start] - first[length]
  }
  const [across, down] = [between('x', 'width'), between('y', 'height')]
  // Apart in both directions, or over each other.
  if (across > 0 === down > 0) return null
  const [gap, length] = across > 0 ? [across, 'width' as const] : [down, 'height' as const]
  return Math.min(a[length], b[length]) < FINGER ? gap : null
}

/** Past this many layers in one frame, a list is not compared pair by pair. */
const MOST_COMPARED = 200

export const touchTargetSpacing: Rule = {
  meta: {
    id: 'touch-target-spacing',
    category: 'accessibility',
    description: 'Small controls side by side should be far enough apart to tap the right one (8px)'
  },
  severity: 'info',
  types: HOLDERS,
  check(holder, place, _system, options) {
    if (holder.childIds.length < 2 || holder.childIds.length > MOST_COMPARED || !place) return null
    if (nameWords(holder.name).some((word) => STRIP_WORDS.has(word))) return null
    const controls = [...layersIn(place.graph, holder)].filter(
      (layer) => layer.visible && PRESSED.includes(layer.type) && namesControl(layer)
    )
    if (controls.length < 2 || isInControl(place)) return null
    const minGap = numberOption(options, 'minGap', 8)
    let closest = minGap
    for (const [index, control] of controls.entries())
      for (const other of controls.slice(index + 1))
        closest = Math.min(closest, gapToMiss(control, other) ?? minGap)
    if (closest >= minGap) return null
    const gap = Math.round(closest * 100) / 100
    const isItsSpacing = holder.layoutMode !== 'NONE' && holder.itemSpacing === closest
    return {
      message: `Controls are ${gap}px apart, which makes the wrong one easy to tap`,
      suggest: `Leave at least ${minGap}px between them, or make them ${FINGER}px`,
      data: { gap, minGap },
      suggestions: isItsSpacing ? [{ kind: 'set', changes: { itemSpacing: minGap } }] : undefined
    }
  }
}

export const imageDescribed: Rule = {
  meta: {
    id: 'image-description',
    category: 'accessibility',
    description: 'Images should say what they show, or that they only decorate'
  },
  severity: 'info',
  check(layer) {
    if (!layer.visible || imageDescription(layer) !== undefined) return null
    // One with no picture is reported as such, and a picture behind others is a background.
    if (!layer.fills.some((fill) => fill.visible && drawsImage(fill))) return null
    if (tagForNode(layer) !== 'img') return null
    return {
      message: 'Image has no description',
      suggest:
        'Say in a sentence what it shows, for people who cannot see it, or mark it as decorative'
    }
  }
}

/** Whether there is something to read or to press in a layer. */
function hasContent(place: Place, layer: SceneNode): boolean {
  if (!layer.visible) return false
  if (layer.type === 'TEXT') return layer.text.trim() !== ''
  if (namesControl(layer)) return true
  for (const inner of layersIn(place.graph, layer)) if (hasContent(place, inner)) return true
  return false
}

export const readingOrder: Rule = {
  meta: {
    id: 'reading-order',
    category: 'accessibility',
    description: 'Layers should be in the order they are read, which keyboards follow'
  },
  severity: 'info',
  types: HOLDERS,
  check(holder, place) {
    const { childIds, layoutMode, layoutDirection } = holder
    // Auto layout places its layers in their order.
    if (!place || layoutMode !== 'NONE') return null
    if (childIds.length < 2 || childIds.length > MOST_COMPARED) return null
    const layers = [...layersIn(place.graph, holder)]
    const ordered = orderAsRead(layers, (layer) => hasContent(place, layer), {
      isRightToLeft: layoutDirection === 'RTL'
    })
    if (!ordered) return null
    const first = ordered.find((layer, index) => layer !== layers[index]) ?? ordered[0]
    const isOurs = holder.type === 'FRAME' && !holder.locked && !place.inComponent
    // In a page kept as its code, another order can be another layout.
    const isMovable = isOurs && holder.writtenElement === null && !holder.written
    // A layer's shadow or turned corner can reach over the next one, which the order then shows.
    const reaches = layers.some(({ effects, rotation }) => effects.length > 0 || rotation !== 0)
    const reorder = { kind: 'reorder', childIds: ordered.map(({ id }) => id) } as const
    return {
      message: `Keyboards and screen readers go through "${holder.name}" in another order than it is read`,
      suggest: `Put "${first.name}" where it is read, in the layers`,
      data: { layer: first.name },
      ...(isMovable && (reaches ? { suggestions: [reorder] } : { fix: reorder }))
    }
  }
}
