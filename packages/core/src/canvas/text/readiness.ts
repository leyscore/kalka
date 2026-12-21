import { DEFAULT_INTER_VERSION, type SceneNode } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import { DEFAULT_FONT_FAMILY } from '#core/constants'
import { transformTextCase } from '#core/text/case'
import { fontManager, weightToStyle } from '#core/text/fonts'
import { fontFamilyKey } from '#core/text/inter'
import {
  fontCoverageDemand,
  fontFaceDemand,
  fontRemoteCoverageDemand,
  fontResolver,
  missingGlyphOccurrences,
  missingGlyphsByScript,
  type FontResolutionCandidate,
  type FontResolutionDemand,
  type FontResolutionSettled,
  type MissingGlyphOccurrence
} from '#core/text/resolver'

import { buildParagraph, wrapWidth, type ParagraphFonts } from './paragraph'
import type { TextPreparationCache } from './preparation-cache'
import { withPreparedText } from './prepared'

/** What text needs to know whether its fonts are there; without a provider only faces count. */
export interface TextFonts extends Partial<ParagraphFonts> {
  textPreparationCache?: TextPreparationCache
  fontsLoaded?: boolean
  onFontResolutionSettled?: FontResolutionSettled
  trackFontDemand?: (node: SceneNode, key: string) => void
}

type LoadedFonts = TextFonts & Required<Pick<ParagraphFonts, 'ck' | 'fontProvider'>>

/**
 * Whether text can be drawn: `ready` in its own fonts, `substituted` in Inter because its own are
 * nowhere to be found, `pending` while they load, or `exhausted` when nothing can draw it.
 */
export type NodeFontReadiness = 'ready' | 'substituted' | 'pending' | 'exhausted'

type Face = Pick<FontResolutionCandidate, 'family' | 'style'>

/** Every font face a layer's text uses, once each. */
function facesOf(fonts: TextFonts, node: SceneNode): Face[] {
  const inter = fonts.interVersion ?? DEFAULT_INTER_VERSION
  const faces = new Map<string, Face>()
  for (const run of [{}, ...node.styleRuns.map(({ style }) => style)]) {
    const { fontFamily, fontWeight, italic }: SceneNode['styleRuns'][number]['style'] = run
    const named = fontFamily ?? (node.fontFamily || DEFAULT_FONT_FAMILY)
    const family = fontFamilyKey(named, inter)
    const style = weightToStyle(fontWeight ?? node.fontWeight, italic ?? node.italic)
    faces.set(`${family}\0${style}`, { family, style })
  }
  return [...faces.values()]
}

/** Asks for a font once, and to be told when this layer can be drawn with it. */
function request(fonts: TextFonts, node: SceneNode, demand: FontResolutionDemand): void {
  fonts.trackFontDemand?.(node, demand.key)
  void fontResolver.demandForNode(demand, node.id, fonts.onFontResolutionSettled)
}

function faceReadiness(fonts: TextFonts, node: SceneNode): NodeFontReadiness {
  const missing = facesOf(fonts, node).filter(
    ({ family, style }) => !fontManager.isStyleLoaded(family, style)
  )
  let readiness: NodeFontReadiness = 'ready'
  for (const { family, style } of missing) {
    const demand = fontFaceDemand(family, style, node.text)
    const { state } = fontResolver.state(demand)
    request(fonts, node, demand)
    if (state !== 'failed' && state !== 'exhausted') readiness = 'pending'
    // Skia slants or thickens another face of the family when the exact one does not exist.
    else if (readiness === 'ready' && !fontManager.isLoaded(family)) readiness = 'exhausted'
  }
  const hasInter = () => fontManager.isStyleLoaded(DEFAULT_FONT_FAMILY, 'Regular')
  return readiness === 'exhausted' && hasInter() ? 'substituted' : readiness
}

/** For each character of the text as its case draws it, where it stands in the layer's own text. */
function sourceOffsets({ text, textCase }: SceneNode): number[] {
  let offset = 0
  return Array.from(text).flatMap((character) => {
    const drawn = Array.from(transformTextCase(character, textCase), () => offset)
    offset += character.length
    return drawn
  })
}

function languageAt(node: SceneNode, offset: number): string | null {
  const run = node.styleRuns.find(({ start, length }) => offset >= start && offset < start + length)
  return run?.style.textLanguage ?? node.textLanguage
}

/** The characters shaping found no glyph for, kept with the paragraph that showed it. */
function missingGlyphs(fonts: LoadedFonts, node: SceneNode): readonly MissingGlyphOccurrence[] {
  return withPreparedText(
    fonts,
    node,
    'coverage',
    () => buildParagraph(fonts, node),
    (prepared) => {
      if (prepared.missingGlyphs) return prepared.missingGlyphs
      prepared.paragraph.layout(wrapWidth(node))
      const drawn = transformTextCase(node.text, node.textCase)
      const lines = prepared.paragraph.getShapedLines()
      prepared.missingGlyphs = missingGlyphOccurrences(drawn, lines, sourceOffsets(node))
      return prepared.missingGlyphs
    }
  )
}

/** Moves a font that loaded without helping to exhausted; says whether more may still come. */
function awaitsCoverage(fonts: TextFonts, node: SceneNode, demand: FontResolutionDemand): boolean {
  const { state } = fontResolver.state(demand)
  if (state === 'idle') request(fonts, node, demand)
  if (state === 'loaded') fontResolver.exhaust(demand)
  return state === 'idle' || state === 'loading'
}

/** Whether a web font of the text has another part to load that may hold `characters`. */
function awaitsWebFontPart(fonts: TextFonts, node: SceneNode, characters: string[]): boolean {
  return facesOf(fonts, node).some(
    ({ family, style }) =>
      fontManager.remoteStyleNeedsCoverage(family, style, characters) &&
      awaitsCoverage(fonts, node, fontRemoteCoverageDemand(family, style, characters))
  )
}

function glyphReadiness(fonts: LoadedFonts, node: SceneNode): NodeFontReadiness {
  const { fontProvider, textPreparationCache: cache } = fonts
  const generation = fontManager.generation()
  if (fontProvider && cache?.hasGlyphCoverage(node, generation, fontProvider)) return 'ready'
  const missing = missingGlyphs(fonts, node)
  if (missing.length === 0) {
    cache?.recordGlyphCoverage(node)
    return 'ready'
  }
  const byScript = missingGlyphsByScript(missing, (offset) => languageAt(node, offset))
  // Every script is asked for, so one that is pending does not hold back the next one's font.
  const waiting = [...byScript].filter(
    ([script, characters]) =>
      awaitsWebFontPart(fonts, node, characters) ||
      awaitsCoverage(fonts, node, fontCoverageDemand(script, characters))
  )
  return waiting.length > 0 ? 'pending' : 'exhausted'
}

function canShape(fonts: TextFonts): fonts is LoadedFonts {
  return fonts.ck !== undefined && fonts.fontProvider != null && fonts.fontsLoaded !== undefined
}

/** Whether a layer's text can be drawn, asking for what it is missing on the way. */
export function nodeFontReadiness(fonts: TextFonts, node: SceneNode): NodeFontReadiness {
  if (node.type !== 'TEXT') return 'ready'
  const faces = faceReadiness(fonts, node)
  if (faces === 'pending' || faces === 'exhausted' || !node.text || !canShape(fonts)) return faces
  const glyphs = glyphReadiness(fonts, node)
  // Inter in place of a missing font shows even where it lacks a glyph no other font has.
  return faces === 'substituted' && glyphs !== 'pending' ? faces : glyphs
}

export function isNodeFontLoaded(fonts: TextFonts, node: SceneNode): boolean {
  const readiness = nodeFontReadiness(fonts, node)
  return readiness === 'ready' || readiness === 'substituted'
}

/** The size of a layer's text, wrapped at `maxWidth` when given; null until its fonts are here. */
export function measureTextNode(
  fonts: TextFonts,
  node: SceneNode,
  maxWidth = wrapWidth(node)
): Size | null {
  if (!fonts.fontsLoaded || !canShape(fonts) || !fonts.fontProvider) return null
  if (node.type !== 'TEXT' || !node.text || !isNodeFontLoaded(fonts, node)) return null
  const measure = () => {
    const paragraph = buildParagraph(fonts, node)
    paragraph.layout(maxWidth)
    const size = {
      width: Math.ceil(paragraph.getLongestLine()),
      height: Math.ceil(paragraph.getHeight())
    }
    paragraph.delete()
    return size
  }
  const { fontProvider, textPreparationCache: cache } = fonts
  // Layout asks for the same text at the same width many times per pass.
  if (!cache) return measure()
  return cache.measure(node, maxWidth, fontManager.generation(), fontProvider, measure)
}
