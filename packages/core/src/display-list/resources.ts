import type {
  CanvasKit,
  Font,
  Image,
  Paragraph,
  TextStyle,
  Typeface,
  TypefaceFontProvider
} from 'canvaskit-wasm'

import type { DisplayFont, DisplayList, DisplayOp } from './types'

/** A font file a list's text can be drawn with, as the page that was captured declared it. */
export interface DisplayFontFile {
  family: string
  /** Its weight, or the lightest and boldest of a variable font's range. */
  weight: number | readonly [number, number]
  italic: boolean
  data: ArrayBuffer | Uint8Array
  /** The characters it covers, as CSS `unicode-range` lists them; all of them when absent. */
  unicodeRange?: string
}

/** A font file as the resources hold it: its typeface, and the name it is shaped under. */
interface LoadedFace {
  lightest: number
  boldest: number
  italic: boolean
  ranges: readonly (readonly [number, number])[] | null
  /** A family name of its own, so shaping uses this very file. */
  alias: string
  typeface: Typeface
}

/** A line of text shaped as the browser shapes it: glyphs, and where each sits on the line. */
export interface ShapedText {
  family: string
  font: Font
  runs: { glyphs: Uint16Array; positions: Float32Array }[]
  /** From the top of the line down to its baseline, before the browser rounds it. */
  ascent: number
  width: number
  /** Whether the family's file lacks a glyph the text needs. */
  unresolved: boolean
  /**
   * Set for a variable font: the file under its own name and the weight the style asks of it.
   * Its glyphs change with the weight, which glyphs drawn one by one cannot set, so the line is
   * drawn as a paragraph, see {@link DisplayResources.paragraph}.
   */
  variation: FontVariation | undefined
}

/** A variable font's file, by the name it is shaped under, at one weight of its range. */
export interface FontVariation {
  alias: string
  weight: number
}

/** How far a face is from a weight, lower first, as CSS font matching orders faces. */
function weightOrder(lightest: number, boldest: number, weight: number): number {
  if (weight >= lightest && weight <= boldest) return 0
  const nearest = weight < lightest ? lightest : boldest
  const distance = Math.abs(nearest - weight)
  if (weight >= 400 && weight <= 500) {
    if (nearest > weight && nearest <= 500) return distance
    return nearest < weight ? 1000 + distance : 2000 + distance
  }
  const preferred = weight < 400 ? nearest < weight : nearest > weight
  return preferred ? distance : 1000 + distance
}

/**
 * The face CSS font matching picks for a weight among a family's: the weight itself, else the
 * nearest on the side CSS looks first, lighter below 400 and bolder above 500.
 */
export function matchFontWeight<Face extends { weight: number | readonly [number, number] }>(
  faces: readonly Face[],
  weight: number
): Face | undefined {
  const order = (face: Face) =>
    typeof face.weight === 'number'
      ? weightOrder(face.weight, face.weight, weight)
      : weightOrder(face.weight[0], face.weight[1], weight)
  return faces.toSorted((a, b) => order(a) - order(b)).at(0)
}

/** The ranges of a CSS `unicode-range`, each as its first and last code point. */
export function parseUnicodeRange(value: string): [number, number][] {
  const ranges: [number, number][] = []
  for (const part of value.split(',')) {
    const match = /^u\+([0-9a-f?]{1,6})(?:-([0-9a-f]{1,6}))?$/i.exec(part.trim())
    if (!match) continue
    const first = Number.parseInt(match[1].replaceAll('?', '0'), 16)
    const last = Number.parseInt(match[2] ?? match[1].replaceAll('?', 'f'), 16)
    ranges.push([first, last])
  }
  return ranges
}

function covers(face: LoadedFace, text: string): boolean {
  if (!face.ranges) return true
  for (const char of text) {
    const point = char.codePointAt(0) ?? 0
    // Spaces and controls draw nothing, whatever file they fall to.
    if (point <= 0x20) continue
    if (!face.ranges.some(([first, last]) => point >= first && point <= last)) return false
  }
  return true
}

/**
 * The font files and decoded images lists are replayed with, held for one CanvasKit. A style
 * draws with the file CSS font matching picks among those registered: the first family held,
 * a file covering the text, then slant, then weight.
 */
export class DisplayResources {
  private readonly provider: TypefaceFontProvider
  private readonly faces = new Map<string, LoadedFace[]>()
  private readonly registered = new WeakSet<object>()
  private readonly images = new Map<string, Image>()
  private readonly sized = new Map<string, Font>()
  private shapes = new WeakMap<DisplayList, Map<DisplayOp, ShapedText | null>>()
  private aliases = 0

  constructor(private readonly ck: CanvasKit) {
    this.provider = ck.TypefaceFontProvider.Make()
  }

  /** Registers a font file, false when it cannot be read; the same buffer is registered once. */
  addFont(file: DisplayFontFile): boolean {
    if (this.registered.has(file.data)) return true
    const alias = `kalka-face-${this.aliases++}`
    // The provider copies the file into CanvasKit's memory once, and the typeface glyphs are
    // drawn with is the one it holds: making another from the bytes held a second copy of every
    // font, megabytes for a fallback such as a CJK face, in memory that never shrinks.
    this.provider.registerFont(file.data, alias)
    const typeface = this.provider.matchFamilyStyle(alias, {}) as Typeface | null
    if (!typeface) return false
    this.registered.add(file.data)
    const family = file.family.toLowerCase()
    const faces = this.faces.get(family) ?? []
    const [lightest, boldest] =
      typeof file.weight === 'number' ? [file.weight, file.weight] : file.weight
    faces.push({
      lightest,
      boldest,
      italic: file.italic,
      ranges: file.unicodeRange ? parseUnicodeRange(file.unicodeRange) : null,
      alias,
      typeface
    })
    this.faces.set(family, faces)
    // A new file can change which one a style matches.
    this.shapes = new WeakMap()
    return true
  }

  /** Decodes an image and keeps it under the address lists name it by; false when it cannot. */
  addImage(source: string, bytes: Uint8Array): boolean {
    if (this.images.has(source)) return true
    const image = this.ck.MakeImageFromEncoded(bytes)
    if (!image) return false
    this.images.set(source, image)
    return true
  }

  forgetImage(source: string): void {
    this.images.get(source)?.delete()
    this.images.delete(source)
  }

  hasImage(source: string): boolean {
    return this.images.has(source)
  }

  image(source: string): Image | undefined {
    return this.images.get(source)
  }

  /**
   * A line of text as glyphs at their places, shaped once for each operation of a list and kept
   * with the list: null when the resources hold no file its font can draw with.
   */
  shape(list: DisplayList, op: Extract<DisplayOp, { op: 'text' }>): ShapedText | null {
    let shapes = this.shapes.get(list)
    if (!shapes) {
      shapes = new Map()
      this.shapes.set(list, shapes)
    }
    let shaped = shapes.get(op)
    if (shaped === undefined) {
      shaped = this.shapeLine(list, op)
      shapes.set(op, shaped)
    }
    return shaped
  }

  /** The file a style draws a text with. */
  private face(style: DisplayFont, text: string): LoadedFace | undefined {
    for (const family of style.families) {
      const faces = this.faces.get(family.toLowerCase())
      if (!faces) continue
      const covering = faces.filter((face) => covers(face, text))
      const slanted = covering.filter((face) => face.italic === style.italic)
      const candidates = slanted.length > 0 ? slanted : covering
      return candidates
        .toSorted(
          (a, b) =>
            weightOrder(a.lightest, a.boldest, style.weight) -
            weightOrder(b.lightest, b.boldest, style.weight)
        )
        .at(0)
    }
    return undefined
  }

  private shapeLine(list: DisplayList, op: Extract<DisplayOp, { op: 'text' }>): ShapedText | null {
    const style = list.fonts.at(op.font)
    const face = style ? this.face(style, op.text) : undefined
    if (!style || !face) return null
    const variation =
      face.lightest === face.boldest
        ? undefined
        : {
            alias: face.alias,
            weight: Math.min(face.boldest, Math.max(face.lightest, style.weight))
          }
    const paragraph = this.line(op, face.alias, variation?.weight)
    try {
      const runs = paragraph
        .getShapedLines()
        .flatMap((line) => line.runs)
        .map((run) => ({ glyphs: run.glyphs.slice(), positions: run.positions.slice() }))
      return {
        family: style.families.at(0) ?? '',
        font: this.font(face, op.size),
        runs,
        ascent: paragraph.getAlphabeticBaseline(),
        width: paragraph.getMaxIntrinsicWidth() - (op.letterSpacing ?? 0),
        unresolved: paragraph.unresolvedCodepoints().length > 0,
        variation
      }
    } finally {
      paragraph.delete()
    }
  }

  /**
   * A line of a variable font laid out to be drawn whole, in `color`: the caller draws it where
   * the line's top left is and deletes it.
   */
  paragraph(
    op: Extract<DisplayOp, { op: 'text' }>,
    variation: FontVariation,
    color: readonly [number, number, number, number]
  ): Paragraph {
    return this.line(op, variation.alias, variation.weight, color)
  }

  /** One line of text laid out with one file, at a weight of its range when it has one. */
  private line(
    op: Extract<DisplayOp, { op: 'text' }>,
    alias: string,
    weight?: number,
    color?: readonly [number, number, number, number]
  ): Paragraph {
    const { ck } = this
    const textStyle: TextStyle = {
      fontFamilies: [alias],
      fontSize: op.size,
      letterSpacing: op.letterSpacing ?? 0
    }
    if (weight !== undefined) {
      // The browser also sets a variable font's optical size to the text's, where it has one.
      textStyle.fontVariations = [
        { axis: 'wght', value: weight },
        { axis: 'opsz', value: op.size }
      ]
    }
    if (color) textStyle.color = ck.Color4f(...color)
    const paragraphStyle = new ck.ParagraphStyle({
      // The browser draws glyphs where the font puts them, without fitting them to pixels.
      disableHinting: true,
      textStyle
    })
    const builder = ck.ParagraphBuilder.MakeFromFontProvider(paragraphStyle, this.provider)
    builder.addText(op.text)
    const paragraph = builder.build()
    builder.delete()
    // One line, however long: the browser already broke the text into lines.
    paragraph.layout(1e7)
    return paragraph
  }

  /** A face at a size, made once. */
  private font(face: LoadedFace, size: number): Font {
    const { ck } = this
    const key = `${face.alias}|${size}`
    let font = this.sized.get(key)
    if (!font) {
      font = new ck.Font(face.typeface, size)
      font.setSubpixel(true)
      font.setLinearMetrics(true)
      font.setHinting(ck.FontHinting.None)
      font.setEdging(ck.FontEdging.AntiAlias)
      this.sized.set(key, font)
    }
    return font
  }

  delete(): void {
    for (const image of this.images.values()) image.delete()
    this.images.clear()
    for (const font of this.sized.values()) font.delete()
    this.sized.clear()
    for (const faces of this.faces.values()) for (const face of faces) face.typeface.delete()
    this.faces.clear()
    this.provider.delete()
  }
}
