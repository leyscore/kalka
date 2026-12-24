import type { NodeType, SceneNode } from '@kalka/scene-graph'

import type { Place } from '#core/lint/place'
import { heldToSystem } from '#core/lint/system'
import type { Finding, LintFixProperty, Rule } from '#core/lint/types'
import { nameWords, nearestValue } from '#core/lint/utils'

import { numberOption } from './options'

export const preferAutoLayout: Rule = {
  meta: {
    id: 'prefer-auto-layout',
    category: 'layout',
    description: 'Frames with multiple children should use auto layout'
  },
  severity: 'info',
  types: ['COMPONENT', 'FRAME'],
  check({ layoutMode, childIds }, _place, _system, options) {
    const children = childIds.length
    if (layoutMode !== 'NONE' || children < numberOption(options, 'minChildren', 2)) return null
    return {
      message: `Frame with ${children} children doesn't use auto layout`,
      suggest: 'Add horizontal or vertical auto layout',
      data: { children }
    }
  }
}

const SPACINGS = [
  ['itemSpacing', 'gap'],
  ['paddingTop', 'paddingTop'],
  ['paddingRight', 'paddingRight'],
  ['paddingBottom', 'paddingBottom'],
  ['paddingLeft', 'paddingLeft']
] as const

/** Spacing that needs no reason; larger steps are multiples of the base. */
const SPACING_STEPS = [1, 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 56, 64, 80, 96, 128]

/** A spacing against the built-in scale, for documents without spacing variables. */
function offSpacingScale(
  property: LintFixProperty,
  label: string,
  value: number,
  base: number
): Finding | null {
  const over = value % base
  if (SPACING_STEPS.includes(value) || over < 0.01 || base - over < 0.01) return null
  const step = base > 0 ? base : 1
  const below = Math.floor(value / step) * step
  const above = Math.ceil(value / step) * step
  const nearest = nearestValue(
    value,
    [...SPACING_STEPS, below, above].filter((candidate) => candidate > 0)
  )
  return {
    message: `${label} ${value}px is not in spacing scale`,
    suggest: `Use a spacing token or a multiple of ${base}px`,
    data: { property, value, base },
    suggestions: nearest === null ? undefined : [{ kind: 'set', changes: { [property]: nearest } }]
  }
}

export const consistentSpacing: Rule = {
  meta: {
    id: 'consistent-spacing',
    category: 'layout',
    description: 'Spacing should follow the spacing scale or the design system'
  },
  severity: 'info',
  types: ['COMPONENT', 'FRAME'],
  check(layer, _place, system, options) {
    if (layer.layoutMode === 'NONE') return null
    const findings: Finding[] = []
    for (const [property, label] of SPACINGS) {
      const value = layer[property]
      if (value <= 0) continue
      if (system.spacing.length === 0) {
        const finding = offSpacingScale(property, label, value, numberOption(options, 'base', 4))
        if (finding) findings.push(finding)
      } else if (!layer.boundVariables[property]) {
        findings.push(
          heldToSystem({ property, label, value, data: { property, value } }, system.spacing)
        )
      }
    }
    return findings
  }
}

const RADIUS_STEPS = [2, 4, 6, 8, 12, 16, 20, 24, 32]
/** The radius that rounds any box fully. */
const FULL_RADIUS = 9999

export const consistentRadius: Rule = {
  meta: {
    id: 'consistent-radius',
    category: 'layout',
    description: 'Corner radius should follow the radius scale or the design system'
  },
  severity: 'info',
  types: ['COMPONENT', 'FRAME', 'INSTANCE', 'RECTANGLE'],
  check({ cornerRadius: radius, width, height, boundVariables }, _place, system) {
    if (radius <= 0) return null
    // A full radius is offered only to a box already rounded that far, which keeps its look.
    const isPill = radius * 2 >= Math.min(width, height)

    if (system.radius.length > 0) {
      if (boundVariables.cornerRadius) return null
      return heldToSystem(
        {
          property: 'cornerRadius',
          label: 'corner radius',
          subject: 'Corner radius',
          value: radius,
          data: { radius },
          wanted: isPill ? FULL_RADIUS : radius
        },
        system.radius.filter(({ value }) =>
          isPill ? value >= FULL_RADIUS || value === radius : value < FULL_RADIUS
        )
      )
    }

    if (radius === FULL_RADIUS || RADIUS_STEPS.includes(radius)) return null
    const nearest = isPill ? FULL_RADIUS : nearestValue(radius, RADIUS_STEPS)
    return {
      message: `Corner radius ${radius}px is not in scale`,
      suggest: 'Use a radius token or a scale value',
      data: { radius },
      suggestions:
        nearest === null ? undefined : [{ kind: 'set', changes: { cornerRadius: nearest } }]
    }
  }
}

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
  types: ['COMPONENT', 'ELLIPSE', 'FRAME', 'INSTANCE', 'RECTANGLE'],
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

type Measure = 'x' | 'y' | 'width' | 'height'
const MEASURES: readonly Measure[] = ['x', 'y', 'width', 'height']

/** Drawings, whose parts line up with each other: rounding one alone would pull it out of place. */
const DRAWN: ReadonlySet<NodeType> = new Set([
  'BOOLEAN_OPERATION',
  'LINE',
  'POLYGON',
  'STAR',
  'VECTOR'
])

/** Whether layout or the text itself sets a measure, so that rounding it would not last. */
function isComputed(layer: SceneNode, holder: SceneNode | undefined, measure: Measure): boolean {
  if (holder && holder.layoutMode !== 'NONE' && layer.layoutPositioning === 'AUTO') {
    if (measure === 'x' || measure === 'y') return true
    const along = holder.layoutMode === 'HORIZONTAL' ? 'width' : 'height'
    const fills = measure === along ? layer.layoutGrow > 0 : layer.layoutAlignSelf === 'STRETCH'
    if (fills && holder.layoutMode !== 'GRID') return true
  }
  if (measure === 'x' || measure === 'y') return false
  if (layer.type === 'TEXT') {
    if (layer.textAutoResize === 'WIDTH_AND_HEIGHT') return true
    if (layer.textAutoResize === 'HEIGHT' && measure === 'height') return true
  }
  if (layer.layoutMode !== 'HORIZONTAL' && layer.layoutMode !== 'VERTICAL') return false
  const isPrimary = (measure === 'width') === (layer.layoutMode === 'HORIZONTAL')
  return (isPrimary ? layer.primaryAxisSizing : layer.counterAxisSizing) !== 'FIXED'
}

export const pixelPerfect: Rule = {
  meta: {
    id: 'pixel-perfect',
    category: 'layout',
    description: 'Elements should align to whole pixels'
  },
  severity: 'info',
  check(layer, place) {
    const off = MEASURES.filter(
      (measure) => Math.abs(layer[measure] - Math.round(layer[measure])) >= 0.01
    )
    if (off.length === 0) return null
    const holder = place?.holder
    const isPart =
      DRAWN.has(layer.type) || holder?.type === 'GROUP' || holder?.type === 'BOOLEAN_OPERATION'
    const toRound = isPart ? [] : off.filter((measure) => !isComputed(layer, holder, measure))
    return {
      message: `Subpixel values: ${off.map((measure) => `${measure}: ${layer[measure]}`).join(', ')}`,
      suggest: 'Round to whole pixels for crisp rendering',
      data: Object.fromEntries(off.map((measure) => [measure, layer[measure]])),
      fix:
        toRound.length === 0
          ? undefined
          : {
              kind: 'set',
              changes: Object.fromEntries(
                toRound.map((measure) => [measure, Math.round(layer[measure])])
              )
            }
    }
  }
}
