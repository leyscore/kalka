import type { Paragraph, TypefaceFontProvider } from 'canvaskit-wasm'

import type { SceneNode } from '@kalka/scene-graph'

import { fontManager } from '#core/text/fonts'

import type { ParagraphBuildOptions } from './paragraph'
import type { FontSnapshot, PreparedText, TextPreparationCache } from './preparation-cache'

interface PreparationFonts {
  textPreparationCache?: TextPreparationCache
  fontProvider?: TypefaceFontProvider | null
}

/** A renderer's fonts as they are now. */
export function fontSnapshot(provider: TypefaceFontProvider): FontSnapshot {
  return { provider, generation: fontManager.generation() }
}

function lendOnce<T>(paragraph: Paragraph, use: (prepared: PreparedText) => T): T {
  try {
    return use({ paragraph })
  } finally {
    paragraph.delete()
  }
}

/** Lends `use` the paragraph `build` makes, kept for the next time when there is a cache. */
export function withPreparedText<T>(
  { textPreparationCache: cache, fontProvider }: PreparationFonts,
  node: SceneNode,
  variant: string,
  build: () => Paragraph,
  use: (prepared: PreparedText) => T
): T {
  if (!cache || !fontProvider) return lendOnce(build(), use)
  return cache.use(node, variant, fontSnapshot(fontProvider), build, use)
}

interface DrawingFonts extends PreparationFonts {
  buildParagraph(node: SceneNode, color: Float32Array, options: ParagraphBuildOptions): Paragraph
}

/** Lends `draw` a layer's text in `color`. One in a paint of its own is never kept: paints change. */
export function withTextParagraph<T>(
  fonts: DrawingFonts,
  node: SceneNode,
  color: Float32Array,
  options: ParagraphBuildOptions,
  draw: (paragraph: Paragraph) => T
): T {
  const build = () => fonts.buildParagraph(node, color, options)
  const lend = ({ paragraph }: PreparedText) => draw(paragraph)
  if (options.foregroundPaint) return lendOnce(build(), lend)
  const variant = ['draw', options.halfLeading ? 'half' : 'full', ...color].join(' ')
  return withPreparedText(fonts, node, variant, build, lend)
}
