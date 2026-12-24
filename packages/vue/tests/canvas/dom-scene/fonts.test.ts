import { describe, expect, test } from 'bun:test'

import {
  addEveryArtboardFont,
  fontsNamed,
  offerArtboardFont,
  offerArtboardFonts,
  textDrawn
} from '#vue/canvas/dom-scene/fonts'
import type { ArtboardFontFace } from '#vue/canvas/dom-scene/frame'

const face = (family: string, weight = '400'): ArtboardFontFace => ({
  family,
  weight,
  style: 'normal',
  data: new ArrayBuffer(1)
})

/** A document that keeps the families of the faces added to it. */
function fontDocument() {
  const added: string[] = []
  class FontFace {
    constructor(readonly family: string) {}
  }
  const doc: Document = Object.assign(Object.create(null), {
    defaultView: { FontFace },
    fonts: { add: (font: FontFace) => added.push(font.family) }
  })
  return { doc, added }
}

describe('artboard fonts', () => {
  test('the first text brings the font the stylesheet sets text in', () => {
    const { doc, added } = fontDocument()
    offerArtboardFonts(doc, [face('Inter'), face('Roboto'), face('Lora')])
    expect(added).toEqual([])
    textDrawn(doc)
    textDrawn(doc)
    expect(added).toEqual(['Inter'])
  })

  test('every face of a family is added once an element names it', () => {
    const { doc, added } = fontDocument()
    offerArtboardFonts(doc, [face('Roboto'), face('Roboto', '700'), face('Lora')])
    fontsNamed(doc, 'style', 'color:red;font-family:"Roboto", sans-serif;width:10px')
    fontsNamed(doc, 'style', 'font-family:"Roboto", sans-serif')
    expect(added).toEqual(['Roboto', 'Roboto'])
    fontsNamed(doc, 'font-family', 'lora')
    expect(added).toEqual(['Roboto', 'Roboto', 'Lora'])
  })

  test('the font shorthand and fallbacks count as naming a family', () => {
    const { doc, added } = fontDocument()
    offerArtboardFonts(doc, [face('Roboto'), face('Noto Sans JP')])
    fontsNamed(doc, 'style', 'font: 700 12px/1.2 Roboto, "Noto Sans JP"')
    expect(added).toEqual(['Roboto', 'Noto Sans JP'])
  })

  test('a font in a variable may be any of them', () => {
    const { doc, added } = fontDocument()
    offerArtboardFonts(doc, [face('Roboto'), face('Lora')])
    fontsNamed(doc, 'style', 'font-family:var(--heading)')
    expect(added).toEqual(['Roboto', 'Lora'])
  })

  test('a family whose name CSS writes otherwise is always added', () => {
    const { doc, added } = fontDocument()
    offerArtboardFonts(doc, [face('Odd "Name"'), face('Lora')])
    expect(added).toEqual(['Odd "Name"'])
  })

  test('a face that loads later is added at once where it is named, else when it is', () => {
    const { doc, added } = fontDocument()
    offerArtboardFonts(doc, [])
    fontsNamed(doc, 'style', 'font-family:Roboto')
    offerArtboardFont(doc, face('Roboto'))
    offerArtboardFont(doc, face('Lora'))
    expect(added).toEqual(['Roboto'])
    fontsNamed(doc, 'style', 'font-family:Lora')
    expect(added).toEqual(['Roboto', 'Lora'])
  })

  test('a document others write in has every face, those that load later too', () => {
    const { doc, added } = fontDocument()
    offerArtboardFonts(doc, [face('Roboto')])
    addEveryArtboardFont(doc)
    offerArtboardFont(doc, face('Lora'))
    expect(added).toEqual(['Roboto', 'Lora'])
  })
})
