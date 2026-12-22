import { isEqual } from 'es-toolkit'

import type { CharacterStyleOverride, StyleRun, TextHyperlink } from '@kalka/scene-graph'
import { parseCSSNumber } from '@kalka/scene-graph/css'
import { clipsBackgroundToText, mergedStyle, pickStyle } from '@kalka/scene-graph/css-model'

import type { DesignElement, DesignNode, DesignStyleDeclaration, LayoutBox } from '../types'
import { inheritedTextStyle, keepsSpaces } from './measured'
import { characterStyleFromCSS, elementHyperlink, type TextContent } from './text-runs'

/**
 * Paragraphs as text layers: a block whose content is only text and inline elements (`a`,
 * `strong`, `span`...) becomes one text layer, its inline elements style runs, as a sentence with
 * a link in it is one text in a design tool, not words placed side by side.
 */

const INLINE_TAGS = new Set([
  'a',
  'abbr',
  'b',
  'bdi',
  'bdo',
  'br',
  'cite',
  'code',
  'del',
  'dfn',
  'em',
  'i',
  'ins',
  'kbd',
  'mark',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'time',
  'u',
  'var'
])

const NONE = /^(?:none|0px|0|rgba\(0, 0, 0, 0\)|transparent)?$/

/** Whether an element paints a box of its own: a background, a border, padding or a shadow. */
export function paintsBox(style: DesignStyleDeclaration): boolean {
  const painted = (property: string) => !NONE.test(pickStyle(style, property)?.trim() ?? '')
  return (
    painted('background-color') ||
    (painted('background-image') && !clipsBackgroundToText(style)) ||
    painted('box-shadow') ||
    ['top', 'right', 'bottom', 'left'].some(
      (side) => painted(`border-${side}-width`) || painted(`padding-${side}`)
    )
  )
}

function isInlineRun(node: DesignNode): boolean {
  if (node.type === 'text') return true
  if (!INLINE_TAGS.has(node.tagName.toLowerCase())) return false
  const style = mergedStyle(node)
  const display = pickStyle(style, 'display') ?? 'inline'
  if (node.tagName.toLowerCase() !== 'br' && display !== 'inline') return false
  return !paintsBox(style) && node.children.every(isInlineRun)
}

/** Whether an element holds a run of text and inline elements only, with some text in it. */
export function isPhrasingBlock(element: DesignElement): boolean {
  const hasText = (node: DesignNode): boolean =>
    node.type === 'text' ? node.text.trim().length > 0 : node.children.some(hasText)
  return (
    element.children.length > 0 &&
    element.children.every(isInlineRun) &&
    hasText(element) &&
    !isSpacedLine(element)
  )
}

/** Whether an element is one line whose inline elements margins set apart, which no run holds. */
function isSpacedLine(element: DesignElement): boolean {
  const line = parseCSSNumber(pickStyle(mergedStyle(element), 'line-height'))
  const lines: LayoutBox[] = []
  const visit = (nodes: readonly DesignNode[]): boolean =>
    nodes.some((node) => {
      if (node.type === 'text') {
        if (node.layoutBox && node.text.trim()) lines.push(node.layoutBox)
        return false
      }
      const style = mergedStyle(node)
      const spaced = ['margin-left', 'margin-right'].some(
        (side) => Math.abs(parseCSSNumber(pickStyle(style, side)) ?? 0) >= 1
      )
      return visit(node.children) || spaced
    })
  const spaced = element.children.map((child) => visit([child])).some(Boolean)
  if (!spaced || lines.length === 0) return false
  const top = Math.min(...lines.map((box) => box.y))
  const bottom = Math.max(...lines.map((box) => box.y + box.height))
  return bottom - top < 1.5 * (line ?? Math.max(...lines.map((box) => box.height)))
}

function override(base: CharacterStyleOverride, style: CharacterStyleOverride) {
  const changes: CharacterStyleOverride = {}
  for (const key of Object.keys(style) as (keyof CharacterStyleOverride)[])
    if (!isEqual(style[key], base[key])) Object.assign(changes, { [key]: style[key] })
  return changes
}

/** How see-through an inline element draws its words: hidden ones not at all. */
function runOpacity(style: DesignStyleDeclaration): number {
  if (pickStyle(style, 'visibility') === 'hidden') return 0
  return parseCSSNumber(pickStyle(style, 'opacity')) ?? 1
}

function fadedFills(fills: CharacterStyleOverride['fills'], opacity: number) {
  return (fills ?? []).map((fill) => ({ ...fill, opacity: fill.opacity * opacity }))
}

/**
 * The text of a phrasing block as a browser shows it, white space collapsed, with a style run
 * for each inline element whose type differs from the block's.
 */
export function phrasingContent(element: DesignElement): TextContent {
  const base = characterStyleFromCSS(inheritedTextStyle(mergedStyle(element)))
  const kept = keepsSpaces(mergedStyle(element))
  let text = ''
  const styleRuns: StyleRun[] = []
  const append = (piece: string) => {
    if (kept) {
      text += piece
      return
    }
    const collapsed = piece.replace(/[\t\n\r ]+/g, ' ')
    text +=
      text.endsWith(' ') || text.endsWith('\n') || text === ''
        ? collapsed.replace(/^ /, '')
        : collapsed
  }
  // A link holds for what is inside its `<a>`, styled elements there too.
  const visit = (nodes: readonly DesignNode[], link: TextHyperlink | undefined, opacity = 1) => {
    for (const node of nodes) {
      if (node.type === 'text') {
        append(node.text)
        continue
      }
      if (node.tagName.toLowerCase() === 'br') {
        text = text.replace(/ $/, '') + '\n'
        continue
      }
      const start = text.length
      const ownLink = elementHyperlink(node)
      const hyperlink = ownLink ?? link
      // A link's run goes before the runs inside it, so their own styles stay on top of it.
      const at = ownLink ? styleRuns.length : -1
      const faded = opacity * runOpacity(mergedStyle(node))
      visit(node.children, hyperlink, faded)
      const style = override(base, characterStyleFromCSS(inheritedTextStyle(mergedStyle(node))))
      if (hyperlink) style.hyperlink = hyperlink
      // A run cannot be see-through: a faded inline element, such as words still to fade in,
      // keeps its place with letters as faded as it.
      if (faded < 1) style.fills = fadedFills(style.fills ?? base.fills, faded)
      const length = text.length - start
      if (length > 0 && Object.keys(style).length > 0) {
        if (at >= 0) styleRuns.splice(at, 0, { start, length, style })
        else styleRuns.push({ start, length, style })
      }
    }
  }
  visit(element.children, undefined)
  const trimmed = kept ? text : text.replace(/\s+$/, '')
  return {
    text: trimmed,
    styleRuns: styleRuns
      .map((run) => ({ ...run, length: Math.min(run.length, trimmed.length - run.start) }))
      .filter((run) => run.length > 0)
  }
}
