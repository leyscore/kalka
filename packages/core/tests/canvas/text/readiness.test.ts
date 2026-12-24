import { expect, test } from 'bun:test'

import { textLayer } from '#core-tests/helpers/text'

import { AwaitedText } from '#core/canvas/renderer/fonts'
import { nodeFontReadiness } from '#core/canvas/text'
import { fontManager } from '#core/text/fonts'
import { fontFaceDemand, fontResolver } from '#core/text/resolver'

test('a picture of text is good for the fonts it was first drawn with', () => {
  const text = textLayer('Hello', { textPicture: Uint8Array.of(1, 2, 3) })
  const awaited = new AwaitedText()
  expect(awaited.isPictureCurrent(text, 1)).toBe(true)
  expect(awaited.isPictureCurrent(text, 1)).toBe(true)
  expect(awaited.isPictureCurrent(text, 2)).toBe(false)
})

test('text is drawn slanted by Skia when its family has no italic', () => {
  const fontFamily = 'Upright Only'
  const demand = fontFaceDemand({ family: fontFamily, style: 'Regular Italic' }, 'Hello')
  fontResolver.exhaust(demand)
  fontManager.markLoaded(fontFamily, 'Regular', new ArrayBuffer(12))
  try {
    const text = textLayer('Hello', { fontFamily, fontWeight: 400, italic: true })
    expect(nodeFontReadiness({}, text)).toBe('ready')
  } finally {
    fontResolver.reset(demand)
  }
})
