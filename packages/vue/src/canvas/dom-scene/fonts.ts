import { addArtboardFont, type ArtboardFontFace } from './frame'

/** What an artboard's document names fonts with, and the faces of the document it has not. */
interface DocumentFonts {
  /** Every font list its elements name, in lower case. */
  named: Set<string>
  waiting: ArtboardFontFace[]
}

const documents = new WeakMap<Document, DocumentFonts>()

/** What an artboard's own stylesheet sets text in where no layer names a font. */
const PAGE_FONT = 'inter'

const FONT_DECLARATION = /font(?:-family)?\s*:\s*([^;]+)/gi

/** What a family's name holds when CSS writes it otherwise than it is spelled, or splits it. */
const WRITTEN_OTHERWISE = /["'\\;]/

/** Whether a font list may name a family. One in a variable may name any. */
function mayName(list: string, family: string): boolean {
  return (
    list.includes('var(') || list.includes(family.toLowerCase()) || WRITTEN_OTHERWISE.test(family)
  )
}

/**
 * Gives an artboard's document the fonts it draws with: each face once an element names its
 * family. A document of a dozen families has some sixty faces, and creating them all took longer
 * than building most artboards.
 */
export function offerArtboardFonts(doc: Document, faces: readonly ArtboardFontFace[]): void {
  documents.set(doc, { named: new Set(), waiting: [...faces] })
  // A family CSS may write in ways a search for its name misses is there from the start.
  addNamed(doc, '')
}

/** Hears that an artboard's document draws text, in the font of its stylesheet for all it says. */
export function textDrawn(doc: Document): void {
  addNamed(doc, PAGE_FONT)
}

/** Hears what a `style` or `font-family` attribute of an artboard's element is set to. */
export function fontsNamed(doc: Document, attribute: string, value: string): void {
  if (!documents.has(doc)) return
  if (attribute === 'font-family') addNamed(doc, value.toLowerCase())
  else if (attribute === 'style' && value.includes('font'))
    for (const [, list] of value.matchAll(FONT_DECLARATION)) addNamed(doc, list.toLowerCase())
}

function addNamed(doc: Document, list: string): void {
  const fonts = documents.get(doc)
  if (!fonts || fonts.named.has(list)) return
  fonts.named.add(list)
  fonts.waiting = fonts.waiting.filter((face) => {
    if (!mayName(list, face.family)) return true
    addArtboardFont(doc, face)
    return false
  })
}

/** A face that loaded after the document opened: added now if something names it. */
export function offerArtboardFont(doc: Document, face: ArtboardFontFace): void {
  const fonts = documents.get(doc)
  if (fonts && ![...fonts.named].some((list) => mayName(list, face.family)))
    fonts.waiting.push(face)
  else addArtboardFont(doc, face)
}

/**
 * Adds every face, now and from now on, to a document others write in: code with styles of its
 * own, or text being edited in place.
 */
export function addEveryArtboardFont(doc: Document): void {
  const fonts = documents.get(doc)
  if (!fonts) return
  documents.delete(doc)
  for (const face of fonts.waiting) addArtboardFont(doc, face)
}
