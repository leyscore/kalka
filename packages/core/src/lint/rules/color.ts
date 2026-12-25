import { tagForNode } from '@kalka/dom-css/export'
import type { Effect, NodeType, SceneNode } from '@kalka/scene-graph'
import { colorToHex, compositeOver, contrastRatio, rgbaToOkHCL } from '@kalka/scene-graph/color'

import { solidColor } from '#core/lint/place'
import type { Finding, Rule } from '#core/lint/types'
import { nameWords } from '#core/lint/utils'

const PAINTED: readonly NodeType[] = [
  'COMPONENT',
  'ELLIPSE',
  'FRAME',
  'INSTANCE',
  'LINE',
  'POLYGON',
  'RECTANGLE',
  'STAR',
  'TEXT',
  'VECTOR'
]

/** Reports only exact matches, whose fix is plain: bind the variable the color already equals. */
export const noHardcodedColors: Rule = {
  meta: {
    id: 'no-hardcoded-colors',
    category: 'design-tokens',
    description: 'Colors that match a color variable should be bound to it'
  },
  severity: 'info',
  types: PAINTED,
  check({ fills, boundVariables }, _place, system) {
    const findings: Finding[] = []
    for (const [index, fill] of fills.entries()) {
      // Paints are drawn from the binding of their own color; one on all of `fills` is ignored.
      const path = `fills/${index}/color`
      if (fill.type !== 'SOLID' || !fill.visible || boundVariables[path]) continue
      const variable = system.colorVariable(fill.color)
      if (!variable) continue
      const color = colorToHex(fill.color)
      const named = { variableId: variable.id, variableName: variable.name }
      findings.push({
        message: `Hardcoded fill color ${color} matches variable "${variable.name}"`,
        suggest: `Bind fill to "${variable.name}"`,
        data: { paint: 'fill', index, color, ...named },
        fix: { kind: 'bind-variable', path, ...named }
      })
    }
    return findings
  }
}

/** What WCAG AA asks of a text, and of a large one, whose thicker letters are easier to tell. */
const AA_RATIO = 4.5
const AA_LARGE_RATIO = 3
/** Large is 18 points, or 14 in bold. */
const LARGE_SIZE = 24
const LARGE_BOLD_SIZE = 18.66
const BOLD_WEIGHT = 700

/** Whether every letter of a text is large. */
function isLarge({ fontSize, fontWeight, styleRuns }: SceneNode): boolean {
  const styles = [{ fontSize, fontWeight }, ...styleRuns.map(({ style }) => style)]
  return styles.every((style) => {
    const size = style.fontSize ?? fontSize
    const isBold = (style.fontWeight ?? fontWeight) >= BOLD_WEIGHT
    return size >= (isBold ? LARGE_BOLD_SIZE : LARGE_SIZE)
  })
}

export const colorContrast: Rule = {
  meta: {
    id: 'color-contrast',
    category: 'accessibility',
    description: 'Text must have sufficient contrast against its background'
  },
  severity: 'error',
  types: ['TEXT'],
  check(layer, place) {
    const background = place?.backdrop
    const ink = background && solidColor(place.graph, layer)
    if (!ink) return null
    const foreground = compositeOver(ink, background)
    const ratio = contrastRatio(foreground, background)
    const minRatio = isLarge(layer) ? AA_LARGE_RATIO : AA_RATIO
    if (ratio >= minRatio) return null
    return {
      message: `Contrast ratio ${ratio.toFixed(2)}:1 is below the ${minRatio}:1 of WCAG AA`,
      suggest: 'Increase contrast between text and background',
      data: {
        // Rounded down, so a ratio just short of the minimum does not read as meeting it.
        ratio: Math.floor(ratio * 100) / 100,
        minRatio,
        foreground: colorToHex(foreground),
        background: colorToHex(background)
      }
    }
  }
}

export const effectStyleRequired: Rule = {
  meta: {
    id: 'effect-style-required',
    category: 'design-tokens',
    description: 'Effects should use shared effect presets or tokens'
  },
  severity: 'info',
  check({ effects, effectStyleId }) {
    if (effects.length === 0 || effectStyleId) return null
    const shown = effects.filter(({ visible }) => visible)
    if (shown.length === 0) return null
    const list = shown.map(({ type, radius }) => `${type} ${radius}px`).join(', ')
    return {
      message: `Effect without shared style: ${list}`,
      suggest: 'Extract reusable shadows and blurs into shared presets or variables',
      data: { effect: shown[0].type, count: shown.length }
    }
  }
}

/** A taller link is a card or a section rather than a button. */
const TALLEST_LINK_BUTTON = 80
const BUTTON_WORDS = new Set(['btn', 'button', 'cta'])

function isButton(layer: SceneNode): boolean {
  const tag = tagForNode(layer)
  if (tag === 'a') return layer.height <= TALLEST_LINK_BUTTON
  return tag === 'button' || nameWords(layer.name).some((word) => BUTTON_WORDS.has(word))
}

/**
 * Whether a shadow is a soft, coloured halo: blurred (a sharp offset one is a graphic device),
 * strong enough to show, and with more OKLCH chroma than a tinted grey.
 */
function isGlow({ type, visible, radius, color }: Effect): boolean {
  if (type !== 'DROP_SHADOW' || !visible || radius < 4 || color.a < 0.1) return false
  return rgbaToOkHCL(color).c > 0.05
}

export const buttonGlow: Rule = {
  meta: {
    id: 'button-glow',
    category: 'design-tokens',
    description: 'Buttons should not float on a coloured shadow'
  },
  severity: 'info',
  types: ['COMPONENT', 'FRAME', 'INSTANCE', 'RECTANGLE'],
  check(layer) {
    if (layer.effects.length === 0 || !layer.visible) return null
    const glow = layer.effects.find(isGlow)
    if (!glow || !isButton(layer)) return null
    return {
      message: 'Button sits on a coloured shadow',
      suggest:
        'Keep the button flat: remove the shadow, or use a neutral one that only lifts it off the page',
      data: { radius: glow.radius }
    }
  }
}
