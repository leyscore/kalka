import { describe, expect, test } from 'bun:test'

import { drawnFaces } from '#vue/canvas/dom-scene/drawn-faces'
import type { ArtboardFontFace } from '#vue/canvas/dom-scene/frame'

const RANGES = {
  latin: 'U+0000-00FF,U+2000-206F',
  latinExt: 'U+0100-02BA, U+1E00-1E9F',
  greek: 'U+0370-0377,U+037A-03FF',
  cyrillic: 'U+0301,U+04??'
}

function face(
  family: string,
  unicodeRange?: string,
  style: ArtboardFontFace['style'] = 'normal',
  weight = '100 900'
): ArtboardFontFace {
  return { family, weight, style, unicodeRange, data: new ArrayBuffer(1) }
}

const inter = Object.values(RANGES).map((range) => face('Inter', range))
const [latin, latinExt, greek, cyrillic] = inter
const italics = Object.values(RANGES).map((range) => face('Inter', range, 'italic'))

const text = (content: string, style = "font-family:'Inter'") =>
  `<body><p style="${style}">${content}</p></body>`

describe('the faces a picture of an artboard carries', () => {
  test('are the files its characters are in', () => {
    expect(drawnFaces(text('Pricing'), inter)).toEqual([latin])
    expect(drawnFaces(text('Prix Ω'), inter)).toEqual([latin, greek])
    expect(drawnFaces(text('Цена'), inter)).toEqual([latin, cyrillic])
  })

  test('hold what the text becomes in another case or form', () => {
    // `text-transform: uppercase` draws ÿ as Ÿ, which is in another file.
    expect(drawnFaces(text('ÿ'), inter)).toContain(latinExt)
    // The letter and its accent are drawn apart when the font has no letter for both.
    expect(drawnFaces(text('é'), inter)).toContain(cyrillic)
  })

  test('hold the characters a stylesheet writes by their number', () => {
    expect(drawnFaces(`<style>a::before{content:"\\3b1 "}</style>Inter`, inter)).toContain(greek)
  })

  test('leave out other families, and italics nothing asks for', () => {
    const faces = [...inter, ...italics, face('Lora')]
    expect(drawnFaces(text('Pricing'), faces)).toEqual([latin])
    const slanted = text('Pricing', "font-family:'Inter';font-style:italic")
    expect(drawnFaces(slanted, faces)).toEqual([latin, italics[0]])
    expect(drawnFaces(text('<em>Now</em>'), faces)).toEqual([latin, italics[0]])
  })

  test('keep a family that only comes in italics', () => {
    const only = face('Script', RANGES.latin, 'italic')
    expect(drawnFaces(text('Hi', 'font-family:Script'), [only])).toEqual([only])
  })

  test('keep a style that has none of the characters, which decides what draws them', () => {
    const icons = face('Inter', 'U+E000-F8FF', 'normal', '400')
    expect(drawnFaces(text('Pricing'), [latin, icons])).toEqual([latin, icons])
  })

  test('keep files that name no characters', () => {
    const whole = face('Inter', undefined, 'normal', '400')
    expect(drawnFaces(text('Pricing'), [whole, latin, greek])).toEqual([whole, latin])
  })

  test('read characters written by their code, and keep every file for those written by name', () => {
    expect(drawnFaces(text('&#945; &amp;'), inter)).toContain(greek)
    expect(drawnFaces(text('&#x3b1;'), inter)).toContain(greek)
    expect(drawnFaces(text('&alpha;'), inter)).toEqual(inter)
  })

  test('are all there when the browser numbers items itself', () => {
    const list = '<ol style="list-style:lower-greek;font-family:Inter"><li>One</li></ol>'
    expect(drawnFaces(list, inter)).toEqual(inter)
  })
})
