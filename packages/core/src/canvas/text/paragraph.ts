import type {
  CanvasKit,
  FontWeight,
  Paint,
  Paragraph,
  ParagraphBuilder,
  TextFontFeatures,
  TextFontVariations,
  TextStyle,
  TypefaceFontProvider
} from 'canvaskit-wasm'

import type { InterVersion, SceneNode, StyleRun } from '@kalka/scene-graph'
import { resolveRGBAForPreview } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'
import { resolveNodeTextDirection } from '@kalka/scene-graph/text-direction'

import { skiaColor } from '#core/canvas/paint/brushes'
import { BLACK, DEFAULT_FONT_FAMILY, DEFAULT_FONT_SIZE } from '#core/constants'
import { transformTextCase } from '#core/text/case'
import { fontManager, weightToStyle } from '#core/text/fonts'

import { paragraphFontFamilyResolver } from './font-families'
import type { ParagraphNode } from './paragraph-inputs'

/** What a paragraph is built with: CanvasKit, the fonts it may use and the document's Inter. */
export interface ParagraphFonts {
  ck: CanvasKit
  fontProvider: TypefaceFontProvider | null
  interVersion?: InterVersion
}

export interface ParagraphBuildOptions {
  /** Splits a line's extra height evenly above and below it, as CSS does. */
  halfLeading?: boolean
  /** Paints the letters with this paint, shader and all, rather than with their colors. */
  foregroundPaint?: Paint
}

/** Wide enough that nothing wraps. */
const UNBOUNDED_WIDTH = 1e6
/** The line height text has when it sets none, as a share of its size. */
const NORMAL_LINE_HEIGHT = 1.2

/** Where text `contentHeight` high starts in its layer, by its vertical alignment. */
export function textVerticalOffset(
  { height, textAlignVertical }: Pick<SceneNode, 'height' | 'textAlignVertical'>,
  contentHeight: number
): number {
  const spare = Math.max(0, height - contentHeight)
  return { TOP: 0, CENTER: spare / 2, BOTTOM: spare }[textAlignVertical]
}

/** The width a layer's text wraps at. */
export function wrapWidth({ textAutoResize, width }: ParagraphNode): number {
  return textAutoResize === 'WIDTH_AND_HEIGHT' ? UNBOUNDED_WIDTH : width || UNBOUNDED_WIDTH
}

/** The axes a run sets, over those its named style stands for in a variable font. */
export function textFontVariations(
  own: SceneNode['fontVariations'] = [],
  named: SceneNode['fontVariations'] | null = null
): TextFontVariations[] | undefined {
  const values = new Map<string, number>()
  for (const { axis, value } of named ?? [])
    if (!own.some((variation) => variation.axis === axis)) values.set(axis, value)
  const axes = [...values].map(([axis, value]) => ({ axis, value }))
  for (const { axis, value } of own) axes.push({ axis, value })
  return axes.length > 0 ? axes : undefined
}

export function textFontFeatures(
  features: SceneNode['fontFeatures'] = []
): TextFontFeatures[] | undefined {
  if (features.length === 0) return undefined
  return features.map(({ tag, enabled }) => ({ name: tag.toLowerCase(), value: Number(enabled) }))
}

/** The color of the first solid paint that shows, or `fallback` when there is none. */
function solidColor(ck: CanvasKit, fills: SceneNode['fills'] | undefined, fallback: Float32Array) {
  const solid = fills?.find(({ visible, type }) => visible && type === 'SOLID')
  if (!solid) return fallback
  const color: Color = resolveRGBAForPreview(solid.color).color
  return skiaColor(ck, color, color.a * solid.opacity)
}

function decorationLine(ck: CanvasKit, decoration: SceneNode['textDecoration']): number {
  if (decoration === 'UNDERLINE') return ck.UnderlineDecoration
  return decoration === 'STRIKETHROUGH' ? ck.LineThroughDecoration : ck.NoDecoration
}

export function textDecorationStyleValue<T>(
  { DecorationStyle }: { DecorationStyle: Record<'Solid' | 'Dotted' | 'Wavy', T> },
  style: SceneNode['textDecorationStyle']
): T {
  return {
    SOLID: DecorationStyle.Solid,
    DOTTED: DecorationStyle.Dotted,
    WAVY: DecorationStyle.Wavy
  }[style]
}

export function textHeightBehaviorValue<T>(
  ck: { TextHeightBehavior: { DisableAll: T } },
  trim: SceneNode['leadingTrim']
): T | undefined {
  return trim === 'CAP_HEIGHT' ? ck.TextHeightBehavior.DisableAll : undefined
}

function paragraphAlign(ck: CanvasKit, align: SceneNode['textAlignHorizontal'], rtl: boolean) {
  const { Center, Justify, Left, Right } = ck.TextAlign
  if (align === 'CENTER') return Center
  if (align === 'JUSTIFIED') return Justify
  // Left and right are the start and the end of the text, which swap when it reads leftwards.
  return (align === 'RIGHT') === rtl ? Left : Right
}

/** How many lines truncated text keeps: as many as asked, or as fit in its box. */
function truncation(node: ParagraphNode): { maxLines?: number; ellipsis?: string } {
  if (node.textTruncation !== 'ENDING') return {}
  const ellipsis = '…'
  if (node.maxLines !== null && node.maxLines > 0) return { ellipsis, maxLines: node.maxLines }
  if (!(node.height > 0)) return { ellipsis }
  const line = node.lineHeight || (node.fontSize || DEFAULT_FONT_SIZE) * NORMAL_LINE_HEIGHT
  return { ellipsis, maxLines: Math.max(1, Math.floor(node.height / line)) }
}

/** Builds one paragraph's styles, for the layer's text and for the runs that change part of it. */
class CharacterStyles {
  private readonly families: ReturnType<typeof paragraphFontFamilyResolver>

  constructor(
    private readonly ck: CanvasKit,
    private readonly node: ParagraphNode,
    private readonly color: Float32Array,
    private readonly halfLeading: boolean,
    interVersion: InterVersion | undefined
  ) {
    this.families = paragraphFontFamilyResolver(interVersion)
  }

  /** The layer's style with what `run` sets in its place. */
  style(run: StyleRun['style'] = {}): TextStyle {
    const { ck, node } = this
    const family = run.fontFamily ?? (node.fontFamily || DEFAULT_FONT_FAMILY)
    const weight = run.fontWeight ?? node.fontWeight
    const italic = run.italic ?? node.italic
    const fontSize = run.fontSize ?? (node.fontSize || DEFAULT_FONT_SIZE)
    // A run may set its line height back to automatic, which is null rather than unset.
    const lineHeight = run.lineHeight === undefined ? node.lineHeight : run.lineHeight
    return new ck.TextStyle({
      color: solidColor(ck, run.fills, this.color),
      fontFamilies: this.families(family),
      fontSize,
      fontStyle: {
        weight: { value: weight } as FontWeight,
        slant: italic ? ck.FontSlant.Italic : ck.FontSlant.Upright
      },
      fontVariations: textFontVariations(
        run.fontVariations ?? node.fontVariations,
        fontManager.namedInstanceVariations(family, weightToStyle(weight, italic))
      ),
      fontFeatures: textFontFeatures(run.fontFeatures ?? node.fontFeatures),
      locale: run.textLanguage ?? node.textLanguage ?? undefined,
      letterSpacing: run.letterSpacing ?? (node.letterSpacing || 0),
      heightMultiplier: lineHeight ? lineHeight / fontSize : undefined,
      halfLeading: this.halfLeading,
      ...this.decoration(run)
    })
  }

  private decoration(run: StyleRun['style']) {
    const { ck, node } = this
    const style = run.textDecorationStyle ?? node.textDecorationStyle
    const fills = run.textDecorationFills ?? node.textDecorationFills
    return {
      decoration: decorationLine(ck, run.textDecoration ?? node.textDecoration),
      decorationStyle: textDecorationStyleValue(ck, style),
      decorationThickness: run.textDecorationThickness ?? node.textDecorationThickness ?? undefined,
      decorationColor: solidColor(ck, fills, this.color)
    }
  }
}

/** Adds the layer's text in order, each run in its own style and the rest in the layer's. */
function addText(
  builder: ParagraphBuilder,
  { text, textCase, styleRuns }: ParagraphNode,
  push: (style: StyleRun['style']) => void
): void {
  const add = (from: number, to?: number) => {
    const part = text.slice(from, to)
    if (part) builder.addText(transformTextCase(part, textCase))
  }
  let done = 0
  for (const { start, length, style } of styleRuns) {
    if (done < start) add(done, start)
    push(style)
    add(start, start + length)
    builder.pop()
    done = start + length
  }
  add(done)
}

/** Lays out a paragraph; text that sizes its own box still aligns to the box when it is wider. */
function layOut(paragraph: Paragraph, node: ParagraphNode): void {
  paragraph.layout(wrapWidth(node))
  if (node.textAutoResize !== 'WIDTH_AND_HEIGHT') return
  paragraph.layout(Math.max(node.width || 1, Math.ceil(paragraph.getLongestLine())))
}

/** A layer's text shaped and laid out in `color`. The caller deletes the paragraph. */
/** The color text is set in, black unless given, and how. */
export type TextLook = [color?: Float32Array, options?: ParagraphBuildOptions]

export function buildParagraph(
  { ck, fontProvider, interVersion }: ParagraphFonts,
  node: ParagraphNode,
  ...[color = skiaColor(ck, BLACK), { halfLeading = false, foregroundPaint } = {}]: TextLook
): Paragraph {
  if (!fontProvider) throw new Error('A paragraph needs a font provider')
  const styles = new CharacterStyles(ck, node, color, halfLeading, interVersion)
  const rtl = resolveNodeTextDirection(node) === 'RTL'
  const textStyle = styles.style()
  const style = new ck.ParagraphStyle({
    ...truncation(node),
    textAlign: paragraphAlign(ck, node.textAlignHorizontal, rtl),
    textDirection: rtl ? ck.TextDirection.RTL : ck.TextDirection.LTR,
    textHeightBehavior: textHeightBehaviorValue(ck, node.leadingTrim),
    textStyle
  })
  const builder = ck.ParagraphBuilder.MakeFromFontProvider(style, fontProvider)
  const behind = foregroundPaint ? new ck.Paint() : null
  behind?.setColor(ck.TRANSPARENT)
  const push = (pushed: TextStyle) => {
    if (foregroundPaint && behind) builder.pushPaintStyle(pushed, foregroundPaint, behind)
    else builder.pushStyle(pushed)
  }
  try {
    if (foregroundPaint) push(textStyle)
    addText(builder, node, (run) => push(styles.style(run)))
    const paragraph = builder.build()
    layOut(paragraph, node)
    return paragraph
  } finally {
    builder.delete()
    behind?.delete()
  }
}
