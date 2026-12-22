import type { FigTextLayout, NodeChange } from '@kalka/kiwi/fig/codec'
import {
  DEFAULT_FONT_FAMILY,
  KALKA_PLUGIN_DATA,
  type SceneNode,
  styleToWeight
} from '@kalka/scene-graph'

import { savedTextLayout } from '../derived-text/data'
import { convertFigmaDerivedTextGlyphs } from '../derived-text/glyphs'
import { convertFontFeatures } from '../font/features'
import { convertFontVariations } from '../font/variations'
import { convertFills } from '../paint'
import { readNodeChangePluginData } from '../plugin-data'
import { importStyleRuns } from '../style/runs'
import { importListLines } from '../text/lines'
import { convertLetterSpacing, convertLineHeight, mapTextDecoration } from '../text/values'

/** How far, in pixels, a saved line may be from the height it was laid out with. */
const LINE_HEIGHT_SLACK = 0.5

/**
 * Whether the saved lines are as far apart as `height`, or the only one is that tall. The height
 * a saved line reports cannot tell: it is the font's own, whatever the text sets.
 */
function laidOutAt(height: number, layout: FigTextLayout | undefined): boolean {
  const lines = layout?.baselines ?? []
  if (lines.length === 0) return false
  const measured =
    lines.length > 1 ? (lines[1].lineY ?? 0) - (lines[0].lineY ?? 0) : layout?.layoutSize?.y
  return measured !== undefined && Math.abs(measured - height) < LINE_HEIGHT_SLACK
}

/**
 * The line height Figma drew the text with. What the text sets can be out of step with its saved
 * layout, when a style changed after it, so it only counts where the lines confirm it; otherwise
 * the height the first line reports does.
 *
 * A percentage, Auto (100%) included, is of the font's own line height, which the line reports
 * with the percentage applied. Figma rounds it to whole pixels: a 12.5px font 1.3 em tall has its
 * lines 16px apart, not 16.25. Text on a path keeps the reported height unrounded.
 *
 * A text Kalka wrote keeps what it sets, Auto included. Its saved lines are as tall as their
 * tallest character, which is no line height for a text of several sizes.
 */
function drawnLineHeight(nc: NodeChange, layout: FigTextLayout | undefined): number | null {
  const auto = !nc.lineHeight || (nc.lineHeight.units === 'PERCENT' && nc.lineHeight.value === 100)
  const set = auto ? null : convertLineHeight(nc.lineHeight, nc.fontSize)
  if (readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.lineHeight)) return set

  const reported = layout?.baselines?.[0]?.lineHeight
  const usable = reported !== undefined && Number.isFinite(reported)
  const ofFontHeight = auto || nc.lineHeight?.units === 'PERCENT'
  if (usable && ofFontHeight && nc.type === 'TEXT') return Math.round(reported)
  if (set !== null && laidOutAt(set, layout)) return set
  return usable ? reported : set
}

/** Null where the font decides, which an instance says with a zero that has no unit. */
function decorationLength(length: NodeChange['textUnderlineOffset']): number | null {
  const fromFont = length?.units === 'RAW' && length.value === 0
  return fromFont ? null : (length?.value ?? null)
}

function decorationFields(nc: NodeChange) {
  return {
    textDecoration: mapTextDecoration(nc.textDecoration),
    textDecorationFills: convertFills(nc.textDecorationFillPaints),
    textDecorationSkipInk: nc.textDecorationSkipInk ?? true,
    textDecorationStyle: (nc.textDecorationStyle ?? 'SOLID') as SceneNode['textDecorationStyle'],
    textDecorationThickness: decorationLength(nc.textDecorationThickness),
    textUnderlineOffset: decorationLength(nc.textUnderlineOffset)
  } satisfies Partial<SceneNode>
}

/**
 * The space between letters, lines and paragraphs, with the unit each was typed in. Figma's own
 * percentage of a line height is of the font's; one typed in is a multiple, saved as RAW.
 */
function spacingFields(nc: NodeChange, layout: FigTextLayout | undefined) {
  const { letterSpacing, lineHeight } = nc
  const inPercent = letterSpacing?.units === 'PERCENT' && letterSpacing.value !== 0
  return {
    letterSpacing: convertLetterSpacing(letterSpacing, nc.fontSize),
    letterSpacingUnit: inPercent ? 'PERCENT' : 'PIXELS',
    lineHeight: drawnLineHeight(nc, layout),
    lineHeightUnit: lineHeight?.units === 'RAW' ? 'PERCENT' : 'PIXELS',
    listLines: importListLines(nc),
    listSpacing: nc.listSpacing ?? 0,
    paragraphIndent: nc.paragraphIndent ?? 0,
    paragraphSpacing: nc.paragraphSpacing ?? 0
  } satisfies Partial<SceneNode>
}

function fontFields(nc: NodeChange) {
  const style = nc.fontName?.style ?? ''
  return {
    fontFamily: nc.fontName?.family ?? DEFAULT_FONT_FAMILY,
    fontFeatures: convertFontFeatures(nc),
    fontSize: nc.fontSize ?? 14,
    fontVariations: convertFontVariations(nc),
    fontWeight: styleToWeight(style),
    italic: /italic/i.test(style)
  } satisfies Partial<SceneNode>
}

export function textFields(nc: NodeChange, blobs: Uint8Array[]) {
  const layout = savedTextLayout(nc)
  const box = layout?.layoutSize
  const text = nc.textData?.characters ?? ''
  return {
    text,
    styleRuns: importStyleRuns(nc),
    ...fontFields(nc),
    ...spacingFields(nc, layout),
    ...decorationFields(nc),
    textCase: (nc.textCase ?? 'ORIGINAL') as SceneNode['textCase'],
    textDirection: readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.textDirection) ?? 'AUTO',
    textAlignHorizontal: (nc.textAlignHorizontal ?? 'LEFT') as SceneNode['textAlignHorizontal'],
    textAlignVertical: (nc.textAlignVertical ?? 'TOP') as SceneNode['textAlignVertical'],
    textAutoResize: (nc.textAutoResize ?? 'NONE') as SceneNode['textAutoResize'],
    leadingTrim: (nc.leadingTrim ?? 'NONE') as SceneNode['leadingTrim'],
    textTruncation: nc.textTruncation === 'ENDING' ? 'ENDING' : 'DISABLED',
    // An instance saves a zero to lift the limit its component sets.
    maxLines: (nc.maxLines || null) as SceneNode['maxLines'],
    derivedLayout: box ? { width: box.x, height: box.y } : null,
    derivedTextGlyphs: convertFigmaDerivedTextGlyphs(layout, blobs, text)
  } satisfies Partial<SceneNode>
}
