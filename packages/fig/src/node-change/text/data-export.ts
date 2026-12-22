import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { normalizeFontFamily } from '@kalka/scene-graph'
import type { CharacterStyleOverride, SceneNode } from '@kalka/scene-graph'

import { applyFontFeaturesToKiwi } from '../font/features'
import { weightToFigmaStyle } from '../font/style'
import { stringToFigmaAxisTag } from '../font/variations'
import { fillToKiwiPaint } from '../paint'
import { exportTextLines } from './lines'

type FontVariation = SceneNode['fontVariations'][number]

export function fontVariationToKiwi({ axis, value }: FontVariation) {
  const variation = { axisName: axis, value }
  const axisTag = stringToFigmaAxisTag(axis)
  return axisTag === undefined ? variation : { ...variation, axisTag }
}

export function figmaFontName(family: string, weight: number, italic: boolean) {
  return {
    family: normalizeFontFamily(family),
    style: weightToFigmaStyle(weight, italic),
    postscript: ''
  }
}

export function inPixels(value: number) {
  return { value, units: 'PIXELS' as const }
}

function setDecoration(entry: NodeChange, style: CharacterStyleOverride): void {
  if (style.textDecoration) entry.textDecoration = style.textDecoration
  if (style.textDecorationStyle) entry.textDecorationStyle = style.textDecorationStyle
  if (style.textDecorationSkipInk !== undefined)
    entry.textDecorationSkipInk = style.textDecorationSkipInk
  if (typeof style.textDecorationThickness === 'number')
    entry.textDecorationThickness = inPixels(style.textDecorationThickness)
  if (typeof style.textUnderlineOffset === 'number')
    entry.textUnderlineOffset = inPixels(style.textUnderlineOffset)
  if (style.textDecorationFills?.length)
    entry.textDecorationFillPaints = style.textDecorationFills.map(fillToKiwiPaint)
}

/**
 * A range's style as an entry of the text's style table: what the range sets, and its font,
 * which Figma reads whole, so what the range leaves out of it comes from the layer.
 */
function styleEntry(node: SceneNode, style: CharacterStyleOverride, styleID: number): NodeChange {
  const entry: NodeChange = {
    styleID,
    fontName: figmaFontName(
      style.fontFamily ?? node.fontFamily,
      style.fontWeight ?? node.fontWeight,
      style.italic ?? node.italic
    )
  }
  if (style.fontSize !== undefined) entry.fontSize = style.fontSize
  if (style.fontVariations?.length)
    entry.fontVariations = style.fontVariations.map(fontVariationToKiwi)
  if (style.fontFeatures?.length) applyFontFeaturesToKiwi(entry, style.fontFeatures)
  if (style.letterSpacing !== undefined) entry.letterSpacing = inPixels(style.letterSpacing)
  if (typeof style.lineHeight === 'number') entry.lineHeight = inPixels(style.lineHeight)
  if (style.fills?.length) entry.fillPaints = style.fills.map(fillToKiwiPaint)
  if (style.hyperlink?.type === 'URL') entry.hyperlink = { url: style.hyperlink.value }
  setDecoration(entry, style)
  return entry
}

/**
 * A text's characters, its lines and its styled ranges: a table of the styles they use, each
 * once, and for every character the entry it is drawn with, 0 being the layer's own style.
 */
export function exportTextData(node: SceneNode): NonNullable<NodeChange['textData']> {
  const text = { characters: node.text, lines: exportTextLines(node) }
  if (node.styleRuns.length === 0) return text

  const idOf = new Map<string, number>()
  const styleOverrideTable: NodeChange[] = []
  const characterStyleIDs = Array.from({ length: node.text.length }, () => 0)
  for (const { start, length, style } of node.styleRuns) {
    const content = JSON.stringify(style)
    let id = idOf.get(content)
    if (id === undefined) {
      id = styleOverrideTable.length + 1
      idOf.set(content, id)
      styleOverrideTable.push(styleEntry(node, style, id))
    }
    characterStyleIDs.fill(id, start, start + length)
  }
  return { ...text, characterStyleIDs, styleOverrideTable }
}
