import { styleNameToWeight, weightToStyleName, type FigmaFontName } from '#core/figma-api/fonts'
import type { LayerHandle } from '#core/figma-api/layer'
import {
  stored,
  type MethodTable,
  type PropertyTable,
  type Writable
} from '#core/figma-api/property'
import { styledTextSegments, type StyledTextSegment } from '#core/figma-api/text-segments'

/** Figma's `{ unit, value }` text metrics: pixels, or a percentage of the font size. */
interface FigmaTextMetric {
  unit: 'PIXELS' | 'PERCENT' | 'AUTO'
  value?: number
}

function isTextMetric(value: unknown): value is FigmaTextMetric {
  return !!value && typeof value === 'object' && typeof Reflect.get(value, 'unit') === 'string'
}

/**
 * A text metric in pixels, as Kalka stores it. Figma's `{ unit, value }` form is accepted next to
 * a bare number; a percentage is of the current font size and `AUTO` is null, the font's own.
 */
function metricPixels(
  layer: LayerHandle,
  given: unknown,
  name: 'lineHeight' | 'letterSpacing'
): number | null {
  if (typeof given === 'number' || (given === null && name === 'lineHeight')) return given
  if (isTextMetric(given)) {
    if (given.unit === 'AUTO' && name === 'lineHeight') return null
    if (typeof given.value === 'number' && given.unit === 'PIXELS') return given.value
    if (typeof given.value === 'number' && given.unit === 'PERCENT') {
      return (given.value / 100) * layer.node.fontSize
    }
  }
  throw new Error(
    `in set_${name}: Expected { unit, value } or a number, got ${JSON.stringify(given)}`
  )
}

const letterSpacing: Writable<number> = {
  get: ({ node }) => node.letterSpacing,
  set: (layer, given) =>
    layer.change({ letterSpacing: metricPixels(layer, given, 'letterSpacing') ?? 0 })
}

const lineHeight: Writable<number | null> = {
  get: ({ node }) => node.lineHeight,
  set: (layer, given) => layer.change({ lineHeight: metricPixels(layer, given, 'lineHeight') })
}

const fontName: Writable<FigmaFontName> = {
  get: ({ node: { fontFamily, fontWeight, italic } }) => ({
    family: fontFamily,
    style: weightToStyleName(fontWeight, italic)
  }),
  set(layer, { family, style }) {
    const { weight, italic } = styleNameToWeight(style)
    const font = { fontFamily: family, fontWeight: weight, italic }
    layer.override(font, ['fontFamily', 'fontWeight'])
  }
}

export const textProperties = {
  characters: stored('text'),
  autoRename: stored('autoRename'),

  fontName,
  fontWeight: stored('fontWeight'),
  fontSize: stored('fontSize'),
  letterSpacing,
  lineHeight,

  textCase: stored('textCase'),
  textDecoration: stored('textDecoration'),
  textDirection: stored('textDirection'),
  textAlignVertical: stored('textAlignVertical'),
  textAlignHorizontal: stored('textAlignHorizontal'),
  textAutoResize: stored('textAutoResize'),
  textTruncation: stored('textTruncation'),
  maxLines: stored('maxLines')
} satisfies PropertyTable

/** Replaces the characters from `start` up to `end`. */
function splice(layer: LayerHandle, start: number, end: number, characters: string): void {
  const { text } = layer.node
  layer.override({ text: text.slice(0, start) + characters + text.slice(end) })
}

export const textMethods = {
  insertCharacters: (layer, start: number, characters: string) =>
    splice(layer, start, start, characters),
  deleteCharacters: (layer, start: number, end: number) => splice(layer, start, end, ''),
  getStyledTextSegments: (
    { node },
    fields: readonly string[],
    start?: number,
    end?: number
  ): StyledTextSegment[] => styledTextSegments(node, fields, start, end)
} satisfies MethodTable
