import { groupBy } from 'es-toolkit'

import type { ArtboardFontFace } from './frame'

type CodeRange = readonly [first: number, last: number]

const BASIC_LATIN: CodeRange = [0x20, 0x7e]
/** What the browser draws of its own accord: a hyphen where it splits a word, an ellipsis, a bullet. */
const DRAWN_UNASKED = '\u2010\u2022\u2026'
/** Lists number their items in characters the page does not hold. */
const NUMBERS_ITEMS = /list-style|counter/i
/** What sets text in italics: a style, or an element whose own style does. */
const SETS_ITALICS = /italic|oblique|<(?:em|i|cite|dfn|var|address)\b/i
/** A character written by its code in hexadecimal, in a style or as an entity. */
const HEX_CHARACTER = /(?:\\|&#x)([\da-f]{1,6})/gi
const DECIMAL_CHARACTER = /&#(\d{1,7});?/g
/** Characters written by name, such as `&eacute;`, past the ones every serializer writes. */
const NAMED_CHARACTER = /&(?!(?:amp|lt|gt|quot|apos|nbsp);)[a-z][\da-z]*;/i

const parsedRanges = new Map<string, CodeRange[]>()

/** A `unicode-range`, such as `U+0400-045F, U+04??`, as the code points each part spans. */
function codeRanges(unicodeRange: string): CodeRange[] {
  let ranges = parsedRanges.get(unicodeRange)
  if (!ranges) {
    ranges = unicodeRange.split(',').map((part): CodeRange => {
      const [first, last = first] = part.trim().replace(/^U\+/i, '').split('-')
      return [
        Number.parseInt(first.replaceAll('?', '0'), 16),
        Number.parseInt(last.replaceAll('?', 'F'), 16)
      ]
    })
    parsedRanges.set(unicodeRange, ranges)
  }
  return ranges
}

/** Every character past basic Latin that `markup` may draw, whatever case or form text takes. */
function drawnCodePoints(markup: string): Set<number> {
  const written = new Set(markup.match(/[\u{80}-\u{10ffff}]/gu))
  const add = (point: number) => {
    if (point >= 0x80 && point <= 0x10ffff) written.add(String.fromCodePoint(point))
  }
  for (const [, code] of markup.matchAll(HEX_CHARACTER)) add(Number.parseInt(code, 16))
  for (const [, code] of markup.matchAll(DECIMAL_CHARACTER)) add(Number.parseInt(code, 10))
  const text = [...written].join('')
  const forms = [text, text.toUpperCase(), text.toLowerCase(), DRAWN_UNASKED].join('')
  const composed = forms + forms.normalize('NFC') + forms.normalize('NFD')
  return new Set(Array.from(composed, (character) => character.codePointAt(0) ?? 0))
}

function covers(face: ArtboardFontFace, points: ReadonlySet<number>): boolean {
  if (!face.unicodeRange) return true
  return codeRanges(face.unicodeRange).some(([first, last]) => {
    if (first <= BASIC_LATIN[1] && last >= BASIC_LATIN[0]) return true
    for (const point of points) if (point >= first && point <= last) return true
    return false
  })
}

function isItalic(face: ArtboardFontFace): boolean {
  return face.style !== 'normal'
}

/**
 * The faces a page draws `markup` with, of those a document has: the ones of the families it
 * names, less the files for scripts it holds no character of and the italics it never asks for.
 * A family comes in a dozen files, so a picture of a few Latin words carried two megabytes of
 * fonts, which the browser copied and read again for every artboard.
 */
export function drawnFaces(markup: string, faces: readonly ArtboardFontFace[]): ArtboardFontFace[] {
  const named = faces.filter((face) => markup.includes(face.family))
  if (NUMBERS_ITEMS.test(markup) || NAMED_CHARACTER.test(markup)) return named
  const italics = SETS_ITALICS.test(markup)
  const upright = new Set(named.filter((face) => !isItalic(face)).map((face) => face.family))
  const points = drawnCodePoints(markup)
  // The files that make up one style of a family. The browser picks the style before the file,
  // so one that has none of the characters keeps its files: without them, another style would
  // draw the text that now falls back to another family.
  const styles = groupBy(
    named.filter((face) => italics || !isItalic(face) || !upright.has(face.family)),
    (face) => `${face.family}\n${face.weight}\n${face.style}`
  )
  const drawn = new Set<ArtboardFontFace>()
  for (const style of Object.values(styles)) {
    const covering = style.filter((face) => covers(face, points))
    for (const face of covering.length > 0 ? covering : style) drawn.add(face)
  }
  return named.filter((face) => drawn.has(face))
}
