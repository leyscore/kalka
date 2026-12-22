import type { SceneNode } from '@kalka/scene-graph'

import { layersIn, type Place } from '#core/lint/place'
import { heldToSystem } from '#core/lint/system'
import type { Finding, Rule } from '#core/lint/types'

import { numberOption } from './options'

export const consistentFontSize: Rule = {
  meta: {
    id: 'consistent-font-size',
    category: 'typography',
    description: 'Text sizes should come from the design system'
  },
  severity: 'info',
  types: ['TEXT'],
  check({ fontSize, boundVariables }, _place, system) {
    // There is no built-in type scale: without font size variables, any size is fine.
    if (system.fontSize.length === 0 || fontSize <= 0 || boundVariables.fontSize) return null
    return heldToSystem(
      {
        property: 'fontSize',
        label: 'text size',
        subject: 'Text size',
        value: fontSize,
        data: { fontSize }
      },
      system.fontSize
    )
  }
}

export const textStyleRequired: Rule = {
  meta: {
    id: 'text-style-required',
    category: 'typography',
    description: 'Text layers should use shared typography tokens or styles'
  },
  severity: 'info',
  types: ['TEXT'],
  check({ text, boundVariables }, _place, system) {
    // Only a document with values to bind can act on this.
    if (!system.hasTypeTokens || text.length <= 2) return null
    if (boundVariables.fontSize || boundVariables.fontFamily) return null
    return {
      message: 'Text layer without typography variable bindings',
      suggest: 'Bind font size or font family to a shared text token when possible'
    }
  }
}

export const minTextSize: Rule = {
  meta: {
    id: 'min-text-size',
    category: 'accessibility',
    description: 'Text should be large enough to be readable (minimum 12px)'
  },
  severity: 'warning',
  types: ['TEXT'],
  check({ fontSize }, _place, _system, options) {
    const minSize = numberOption(options, 'minSize', 12)
    if (fontSize >= minSize) return null
    return {
      message: `Text size ${fontSize}px is below minimum ${minSize}px`,
      suggest: `Increase to at least ${minSize}px for readability`,
      data: { fontSize, minSize },
      suggestions: [{ kind: 'set', changes: { fontSize: minSize } }]
    }
  }
}

export const noMixedStyles: Rule = {
  meta: {
    id: 'no-mixed-styles',
    category: 'typography',
    description: 'Text layers should not mix multiple styles in one node'
  },
  severity: 'info',
  types: ['TEXT'],
  check({ text, styleRuns }) {
    if (styleRuns.length === 0 || text.length < 2) return null
    return {
      message: 'Text layer has mixed font styles',
      suggest: 'Split into separate text layers or unify the text style',
      data: { styleRuns: styleRuns.length }
    }
  }
}

const inHundredths = (value: number) => Math.round(value * 100) / 100
/** Slack for limits that rounding to whole px on the canvas falls just short of. */
const ROUNDING_SLACK = 0.002

/** Limits are fractions of the font size, and `minSize` is where a heading starts. */
export const headingTracking: Rule = {
  meta: {
    id: 'heading-tracking',
    category: 'typography',
    description:
      'Large headings should not be tracked or leaded so tightly that letters and lines collide'
  },
  severity: 'info',
  types: ['TEXT'],
  check({ visible, fontSize, letterSpacing, lineHeight, height }, _place, _system, options) {
    if (!visible || fontSize < numberOption(options, 'minSize', 40)) return null
    const minTracking = numberOption(options, 'minTracking', -0.03)
    const minLeading = numberOption(options, 'minLineHeight', 0.95)
    const advice = 'Balance the lines with text-wrap: balance rather than squeezing them'
    const findings: Finding[] = []

    const tracking = inHundredths(letterSpacing / fontSize)
    if (letterSpacing / fontSize < minTracking - ROUNDING_SLACK)
      findings.push({
        message: `${fontSize}px heading tracked to ${tracking}em`,
        suggest: `Keep letter spacing at or above ${minTracking}em. ${advice}`,
        data: { fontSize, property: 'letterSpacing', value: tracking },
        suggestions: [
          { kind: 'set', changes: { letterSpacing: inHundredths(minTracking * fontSize) } }
        ]
      })

    // Lines collide only where there are two: a box taller than a line and a half.
    const wraps = lineHeight !== null && height > lineHeight * 1.5
    if (wraps && lineHeight / fontSize < minLeading - ROUNDING_SLACK) {
      const leading = inHundredths(lineHeight / fontSize)
      findings.push({
        message: `${fontSize}px heading wraps with line height ${leading}`,
        suggest: `Keep line height at or above ${minLeading}. ${advice}`,
        data: { fontSize, property: 'lineHeight', value: leading },
        suggestions: [{ kind: 'set', changes: { lineHeight: Math.ceil(minLeading * fontSize) } }]
      })
    }
    return findings
  }
}

/** Whether a text reads in capitals, by its style or as typed; one letter does not say. */
function inCapitals({ text, textCase }: SceneNode): boolean {
  if (textCase === 'UPPER') return true
  const letters = text.replaceAll(/\P{L}/gu, '')
  const upper = letters.toUpperCase()
  return letters.length > 1 && letters === upper && upper !== letters.toLowerCase()
}

/** The text read first in a layer, or undefined when it shows none. */
function firstText(place: Place, layer: SceneNode): SceneNode | undefined {
  if (!layer.visible) return undefined
  if (layer.type === 'TEXT') return layer
  for (const inner of layersIn(place.graph, layer)) {
    const text = firstText(place, inner)
    if (text) return text
  }
  return undefined
}

/** The text read right under a layer, where layers stack; wrappers with nothing else count as it. */
function textUnder(layer: SceneNode, place: Place | null): SceneNode | undefined {
  let above = layer
  for (let around = place; around; around = around.outer) {
    const { holder } = around
    if (holder.layoutMode === 'HORIZONTAL' || holder.layoutMode === 'GRID') return undefined
    const shown = [...layersIn(around.graph, holder)].filter(({ visible }) => visible)
    // A hidden wrapper is not among them, and what is read first is then what is under it.
    const next = shown.at(shown.indexOf(above) + 1)
    if (next) return firstText(around, next)
    if (shown.length !== 1) return undefined
    above = holder
  }
  return undefined
}

export const trackedCapsEyebrow: Rule = {
  meta: {
    id: 'tracked-caps-eyebrow',
    category: 'typography',
    description: 'A small tracked capitals label above a heading reads as a template'
  },
  severity: 'info',
  types: ['TEXT'],
  check(layer, place, _system, options) {
    const { text, fontSize, letterSpacing } = layer
    if (!layer.visible || text.length > 48) return null
    if (fontSize > numberOption(options, 'maxSize', 14)) return null
    if (letterSpacing / fontSize < numberOption(options, 'minTracking', 0.05)) return null
    if (!inCapitals(layer)) return null
    const heading = textUnder(layer, place)
    if (!heading || heading.fontSize < fontSize * numberOption(options, 'headingRatio', 1.6))
      return null
    return {
      message: `Tracked capitals label "${text.trim()}" above the heading "${heading.text.trim().slice(0, 40)}"`,
      suggest:
        'Remove the label, or say it as a sentence-case subtitle under the heading; keep capitals for real labels such as table headers',
      data: { headingId: heading.id, fontSize, letterSpacing }
    }
  }
}
