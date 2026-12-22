import type { Rect, Vector } from '../primitives'
import type { Fill } from './paint'
import type { VectorNetwork } from './vector'

export type TextAutoResize = 'NONE' | 'HEIGHT' | 'WIDTH_AND_HEIGHT' | 'TRUNCATE'
export type TextAlignVertical = 'TOP' | 'CENTER' | 'BOTTOM'
export type TextCase = 'ORIGINAL' | 'UPPER' | 'LOWER' | 'TITLE'
export type TextDecoration = 'NONE' | 'UNDERLINE' | 'STRIKETHROUGH'
export type TextDecorationStyle = 'SOLID' | 'DOTTED' | 'WAVY'
export type LeadingTrim = 'NONE' | 'CAP_HEIGHT'
export type TextDirection = 'AUTO' | 'LTR' | 'RTL'

/**
 * The unit a text's line height or letter spacing is set in, as Figma shows it back: pixels, or
 * a percentage of the font size. The field itself always holds pixels.
 */
export type TextSpacingUnit = 'PIXELS' | 'PERCENT'
/** Figma's list types: a paragraph that is no list, a numbered one or a bulleted one. */
export type TextListType = 'NONE' | 'ORDERED' | 'UNORDERED'

/** One paragraph's list: its type and how deep it is nested, 0 for the outermost list. */
export interface TextListLine {
  type: TextListType
  level: number
}

/** A place on an axis of a variable font, such as `wght` at 450. */
export interface FontVariation {
  axis: string
  value: number
}

/** An OpenType feature turned on or off, whatever the font does by itself. */
export interface FontFeature {
  tag: string
  enabled: boolean
}

/**
 * Where a link in a text goes, as Figma's `HyperlinkTarget`: a web address, or a layer of the
 * file by its id.
 */
export interface TextHyperlink {
  type: 'URL' | 'NODE'
  value: string
}

/** What a stretch of characters can have of its own. */
interface CharacterFields {
  fontFamily: string
  fontWeight: number
  italic: boolean
  fontSize: number
  fontVariations: FontVariation[]
  fontFeatures: FontFeature[]
  letterSpacing: number
  /** In pixels; null is the font's own. */
  lineHeight: number | null
  textLanguage: string | null
  textDecoration: TextDecoration
  textDecorationStyle: TextDecorationStyle
  textDecorationFills: Fill[]
  textDecorationSkipInk: boolean
  textDecorationThickness: number | null
  textUnderlineOffset: number | null
}

export interface CharacterStyleOverride extends Partial<CharacterFields> {
  fills?: Fill[]
  /** The link the characters open, Figma's hyperlink on a range of text. */
  hyperlink?: TextHyperlink
}

/** Characters styled apart from the rest of their text, counted in UTF-16 units. */
export interface StyleRun {
  start: number
  length: number
  style: CharacterStyleOverride
}

interface ParagraphFields {
  textAlignHorizontal: 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED'
  textAlignVertical: TextAlignVertical
  textDirection: TextDirection
  textCase: TextCase
  leadingTrim: LeadingTrim
  /** Whether `lineHeight` was set as a percentage of the font size; it still holds pixels. */
  lineHeightUnit: TextSpacingUnit
  /** Whether `letterSpacing` was set as a percentage of the font size; it still holds pixels. */
  letterSpacingUnit: TextSpacingUnit
  /** Space after each paragraph but the last, in pixels. */
  paragraphSpacing: number
  /** Indent of each paragraph's first line, in pixels. */
  paragraphIndent: number
  /** Space between the items of a list, in pixels, as Figma's list spacing; 0 sets none. */
  listSpacing: number
}

/** A path that text runs along. */
export interface TextPathData {
  network: VectorNetwork
  /** The size of the box the network is drawn in. */
  normalizedSize: Vector
  /** Where along the path the text starts, and whether it runs the way the path does. */
  tValue: number
  forward: boolean
}

/**
 * The outline of one glyph as it is drawn, in font units: painting multiplies it by `fontSize`,
 * then by the scales. A `.fig` file brings them, and editing or reflowing the text makes them.
 */
export interface DerivedTextGlyph extends Vector {
  commandsBlob: Uint8Array
  fontSize: number
  /** Where the glyph's cluster starts in the text, when shaping told. */
  firstCharacter?: number
  /** In radians, as Figma's glyphs; none for text on a straight line. */
  rotation?: number
  /**
   * Horizontal advance in pixels at `fontSize`, before `scaleX`, when the shaping source gave
   * one; where the glyph ends, so decorations stop at the text rather than the layer's edge.
   */
  advance?: number
  /**
   * How much resizing stretched the glyph along each axis, 1 when absent. It applies outside the
   * rotation, as it does to stroke outlines, so it can't be part of `fontSize`: a rotated letter
   * would no longer match its outline.
   */
  scaleX?: number
  scaleY?: number
}

/** The fields that only text layers use. */
export interface TextFields extends CharacterFields, ParagraphFields {
  text: string
  styleRuns: StyleRun[]
  /**
   * Each paragraph's list, one entry per line of `text`; empty when no paragraph is in a list.
   * Read it through `textListLines`, which fits it to the text's lines.
   */
  listLines: TextListLine[]
  textAutoResize: TextAutoResize
  textTruncation: 'DISABLED' | 'ENDING'
  maxLines: number | null
  /** The text as it was last drawn, dropped once an edit makes it stale. */
  textPicture: Uint8Array | null
  derivedTextGlyphs: DerivedTextGlyph[] | null
  textPathData: TextPathData | null
  /** Where the path's box is in the layer. */
  textPathBox: Rect | null
}
