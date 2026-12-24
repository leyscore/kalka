import type { GUID, Optional, Vector } from '../types'
import type { Paint } from './paint'

/** A font as a file names it. */
type FontName = Record<'family' | 'style', string> & { postscript?: string }

/** A number with the unit it is in, such as `PIXELS` or `PERCENT`. */
type Measure = { value: number; units: string }

type Baseline = Record<
  'firstCharacter' | 'endCharacter' | 'width' | 'lineHeight' | 'lineAscent',
  number
> & { position: Vector; lineY?: number }

type SavedGlyph = Record<'firstCharacter' | 'fontSize' | 'advance', number> & {
  position: Vector
  /** The glyph's outline, as the index of a blob of the message. */
  commandsBlob?: number
  /** How far the glyph is turned, in radians, on a text that follows a path; absent elsewhere. */
  rotation?: number
}

interface FontMetaData {
  key: FontName
  fontLineHeight: number
  fontWeight?: number
  fontStyle?: string
  fontDigest?: Uint8Array | Record<string, number>
}

/**
 * The text layout Figma saved: in `derivedTextData`, or in `textData` in files written before
 * Figma moved it there.
 */
export interface FigTextLayout extends Optional<
  number,
  'truncationStartIndex' | 'truncatedHeight'
> {
  layoutSize?: Vector
  baselines?: Baseline[]
  glyphs?: SavedGlyph[]
  fontMetaData?: FontMetaData[]
  derivedLines?: Array<{ directionality: 'LTR' | 'RTL' }>
  logicalIndexToCharacterOffsetMap?: number[]
}

/** A text's characters, with the styles of its ranges as records of the overridden fields. */
export interface TextData<Style> extends FigTextLayout {
  characters: string
  /** For each character, the `styleID` of its entry in the table, or 0 for the layer's style. */
  characterStyleIDs?: number[]
  styleOverrideTable?: Style[]
  lines?: Array<{ lineType?: string } & Optional<number, 'styleId' | 'indentationLevel'>>
}

type LigatureField =
  `fontVariant${'Common' | 'Contextual' | 'Discretionary' | 'Historical'}Ligatures`
type NumericVariantField = `fontVariantNumeric${'Figure' | 'Fraction' | 'Spacing'}`

/** Text fields of a layer, or of the characters a style override covers. */
export interface TextFields
  extends
    Optional<
      number,
      | 'fontSize'
      | 'fontWeight'
      | 'listSpacing'
      | 'paragraphIndent'
      | 'paragraphSpacing'
      | 'textBidiVersion'
      | 'textExplicitLayoutVersion'
      | 'textUserLayoutVersion'
    >,
    Optional<
      string,
      | NumericVariantField
      | 'emojiImageSet'
      | 'fontVariantCaps'
      | 'fontVersion'
      | 'textAlignHorizontal'
      | 'textAlignVertical'
      | 'textAutoResize'
      | 'textDecoration'
      | 'textDecorationStyle'
    >,
    Optional<
      boolean,
      LigatureField | 'fontVariantOrdinal' | 'fontVariantSlashedZero' | 'textDecorationSkipInk'
    >,
    Optional<Measure, 'letterSpacing' | 'lineHeight'>,
    Optional<Partial<Measure>, 'textDecorationThickness' | 'textUnderlineOffset'>,
    Optional<string[], 'toggledOffOTFeatures' | 'toggledOnOTFeatures'> {
  fontName?: FontName
  fontVariations?: Array<{ axisTag?: number; axisName?: string; value?: number }>
  textDecorationFillPaints?: Paint[]
  derivedTextData?: FigTextLayout
  /** A link on the text, or on the characters of a style override. */
  hyperlink?: { url?: string; guid?: GUID; openInNewTab?: boolean }
}
