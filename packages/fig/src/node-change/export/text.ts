import { KALKA_PLUGIN_DATA, spacingPercent, type SceneNode } from '@kalka/scene-graph'

import { buildNodeDerivedTextData } from '../derived-text/build'
import { applyFontFeaturesToKiwi } from '../font/features'
import { fillToKiwiPaint } from '../paint'
import { keepPluginData } from '../plugin-export'
import { exportTextData, figmaFontName, fontVariationToKiwi, inPixels } from '../text/data-export'
import type { LayerDraft } from './draft'

/** The versions of Figma's text engine Kalka's own layout matches. */
const LAYOUT_VERSIONS = {
  textUserLayoutVersion: 4,
  textExplicitLayoutVersion: 1,
  textBidiVersion: 1
}

/** Spacing in the unit it was set in; Figma saves a line height in percent as a multiple. */
function writeSpacing({ node, record }: LayerDraft): void {
  const { fontSize, lineHeight, letterSpacing } = node
  const inPercent = (unit: string) => unit === 'PERCENT' && fontSize > 0
  if (lineHeight !== null)
    record.lineHeight = inPercent(node.lineHeightUnit)
      ? { value: spacingPercent(lineHeight, fontSize) / 100, units: 'RAW' }
      : inPixels(lineHeight)
  record.letterSpacing = inPercent(node.letterSpacingUnit)
    ? { value: spacingPercent(letterSpacing, fontSize), units: 'PERCENT' }
    : inPixels(letterSpacing)
  if (node.paragraphSpacing !== 0) record.paragraphSpacing = node.paragraphSpacing
  if (node.paragraphIndent !== 0) record.paragraphIndent = node.paragraphIndent
  if (node.listSpacing !== 0) record.listSpacing = node.listSpacing
}

function writeDecoration({ node, record }: LayerDraft): void {
  record.textDecorationSkipInk = node.textDecorationSkipInk
  if (node.textDecoration !== 'NONE') record.textDecoration = node.textDecoration
  if (node.textDecorationStyle !== 'SOLID') record.textDecorationStyle = node.textDecorationStyle
  if (node.textDecorationThickness !== null)
    record.textDecorationThickness = inPixels(node.textDecorationThickness)
  if (node.textUnderlineOffset !== null)
    record.textUnderlineOffset = inPixels(node.textUnderlineOffset)
  if (node.textDecorationFills.length > 0)
    record.textDecorationFillPaints = node.textDecorationFills.map(fillToKiwiPaint)
}

/** A text's glyphs, laid out so readers need not have its fonts. */
export function writeGlyphs({ session, node, record }: LayerDraft): void {
  const { blobs, digests: digestMap, glyphBlobs: glyphBlobMap, runtime } = session
  if (!digestMap) return
  const shapeText: typeof runtime.shapeText = (text) => runtime.shapeText(text)
  const context = { digestMap, blobs, glyphBlobMap, shapeText }
  record.derivedTextData = buildNodeDerivedTextData(node, context)
}

/** `TRUNCATE` is the plugin API's word for a fixed box, which files have no name for. */
export function writtenResizing({ textAutoResize }: SceneNode) {
  return textAutoResize === 'TRUNCATE' ? 'NONE' : textAutoResize
}

export function writeText(draft: LayerDraft): void {
  const { node, record, saved } = draft
  const { textDirection, lineHeight } = KALKA_PLUGIN_DATA
  keepPluginData(node, textDirection, node.textDirection)
  // Figma's fields cannot tell an automatic line height from one of the same size.
  const isAutoOrMixed = node.lineHeight === null || node.styleRuns.length > 0
  keepPluginData(node, lineHeight, isAutoOrMixed ? 'AS_SET' : null)

  Object.assign(record, LAYOUT_VERSIONS)
  record.textData = exportTextData(node)
  record.fontName = figmaFontName(node.fontFamily, node.fontWeight, node.italic)
  record.fontSize = node.fontSize
  record.fontVersion = ''
  record.emojiImageSet = 'APPLE'
  record.fontVariantCommonLigatures = true
  record.fontVariantContextualLigatures = true
  applyFontFeaturesToKiwi(record, node.fontFeatures)
  if (node.fontVariations.length > 0)
    record.fontVariations = node.fontVariations.map(fontVariationToKiwi)

  // Figma's files leave a fixed box out: a text read without one says so only once it was changed.
  const resizing = writtenResizing(node)
  if (resizing !== 'NONE' || !node.source.id || 'textAutoResize' in saved)
    record.textAutoResize = resizing
  record.textAlignHorizontal = node.textAlignHorizontal
  record.textAlignVertical = node.textAlignVertical
  if (node.textCase !== 'ORIGINAL') record.textCase = node.textCase
  if (node.textTruncation !== 'DISABLED') record.textTruncation = node.textTruncation
  if (node.maxLines !== null) record.maxLines = node.maxLines
  if (node.leadingTrim !== 'NONE') record.leadingTrim = node.leadingTrim
  writeSpacing(draft)
  writeDecoration(draft)
}
