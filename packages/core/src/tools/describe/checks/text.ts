import type { Fill, SceneNode } from '@kalka/scene-graph'
import { colorDistance, colorToHex, compositeOver, contrastRatio } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import { backgroundOf, solidFill, type Check } from '#core/tools/describe/subject'

/** WCAG AA, for body text and for large text. */
const AA_CONTRAST = 4.5
const AA_LARGE_CONTRAST = 3
/** Capitals longer than a label tire the eye past this size. */
const LARGEST_CAPITALS = 13

const isText = ({ type }: SceneNode): boolean => type === 'TEXT'

const calledBy = ({ name, text }: SceneNode): string => name || text.slice(0, 20) || 'Text'

/** Large text is at least 18pt, or 14pt when bold; a point is 4/3 px. */
const isLarge = (size: number, weight: number): boolean =>
  size >= 24 || (weight >= 700 && size >= (14 * 4) / 3)

/** A layer of several styles is large when all of them are. */
const isLargeText = ({ fontSize, fontWeight, styleRuns }: SceneNode): boolean =>
  isLarge(fontSize, fontWeight) &&
  styleRuns.every(({ style }) =>
    isLarge(style.fontSize ?? fontSize, style.fontWeight ?? fontWeight)
  )

/** Translucent text is seen mixed with what is behind it. */
const seenColor = (fill: Fill, layerOpacity: number, behind: Color): Color =>
  compositeOver(fill.color, behind, layerOpacity * fill.opacity * fill.color.a)

/** Two decimals, rounded down so that a failing 4.499 does not read as a passing 4.50. */
const writtenRatio = (ratio: number): string => (Math.floor(ratio * 100) / 100).toFixed(2)

export const fadedText: Check = function* ({ layer, graph }) {
  const ink = isText(layer) ? solidFill(layer) : undefined
  const paper = ink && backgroundOf(layer, graph)
  if (!paper) return
  const distance = colorDistance(ink.color, paper)
  if (distance >= 15) return
  yield {
    severity: 'warning',
    message: `Low contrast: text ${colorToHex(ink.color)} on ${colorToHex(paper)} (distance ${Math.round(distance)})`,
    suggestion: 'Increase color difference'
  }
}

export const unreadableText: Check = function* ({ children, graph }) {
  for (const text of children.filter(isText)) {
    const ink = solidFill(text)
    if (!ink) {
      yield {
        severity: 'error',
        message: `"${calledBy(text)}" has no color — invisible`,
        suggestion: 'Add color="#hex"'
      }
      continue
    }
    // Which color a variable gives depends on the mode in use, so the stored one proves nothing;
    // the color-contrast lint rule leaves it out for the same reason.
    if (text.boundVariables[`fills/${text.fills.indexOf(ink)}/color`]) continue
    const paper = backgroundOf(text, graph)
    if (!paper) continue
    const ratio = contrastRatio(seenColor(ink, text.opacity, paper), paper)
    const required = isLargeText(text) ? AA_LARGE_CONTRAST : AA_CONTRAST
    if (ratio >= required) continue
    yield {
      severity: 'error',
      message: `"${calledBy(text)}" contrast ${writtenRatio(ratio)}:1 is below WCAG AA ${required}:1 (${colorToHex(ink.color)} on ${colorToHex(paper)})`,
      suggestion: 'Increase contrast between text and background'
    }
  }
}

export const looseText: Check = function* ({ layer, flow }) {
  const room = layer.width - layer.paddingLeft - layer.paddingRight
  for (const child of flow.filter(isText)) {
    const { textAutoResize, width, height, fontSize } = child
    const start = child.text.slice(0, 25)
    if (textAutoResize === 'WIDTH_AND_HEIGHT' && width > room + 1) {
      yield {
        severity: 'warning',
        message: `Text "${start}…" is ${Math.round(width)}px wide, parent has ${Math.round(room)}px`,
        suggestion: 'Use w="fill" or constrain width'
      }
    }
    if (textAutoResize === 'HEIGHT' && child.maxLines === 0 && height > fontSize * 1.8) {
      const lines = Math.round(height / (fontSize * 1.3))
      yield {
        severity: 'warning',
        message: `Text "${start}" wraps to ~${lines} lines in ${Math.round(width)}px`,
        suggestion: 'Widen container, use maxLines={1}, or shorten text'
      }
    }
  }
}

export const largeCapitals: Check = function* ({ children }) {
  for (const { text, fontSize } of children.filter(isText)) {
    const capitals = text.length > 1 && /[A-ZА-ЯЁ]/.test(text) && text === text.toUpperCase()
    if (!capitals || fontSize <= LARGEST_CAPITALS) continue
    yield {
      severity: 'info',
      message: `"${text.slice(0, 30)}" is uppercase at ${fontSize}px — only for small labels ≤${LARGEST_CAPITALS}px`,
      suggestion: 'Reduce size or use mixed case'
    }
  }
}

export const nestedText: Check = function* ({ layer, graph }) {
  if (!isText(layer)) return
  for (const inner of graph.getChildren(layer.id).filter(isText)) {
    yield {
      severity: 'error',
      message: `Nested Text "${inner.text.slice(0, 20)}" inside "${layer.text.slice(0, 20)}" — causes overflow`,
      suggestion: 'Split into separate <Text> elements in a flex="row" wrapper'
    }
  }
}
