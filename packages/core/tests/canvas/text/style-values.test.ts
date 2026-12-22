import { expect, test } from 'bun:test'

import { createDefaultNode } from '@kalka/scene-graph'

import { isNodeFontLoaded } from '#core/canvas/text'
import {
  textDecorationStyleValue,
  textFontFeatures,
  textFontVariations,
  textHeightBehaviorValue
} from '#core/canvas/text/paragraph'
import { getCanvasKit } from '#core/canvaskit'
import { fontManager } from '#core/text/fonts'

test('each line style is the one of the same name in Skia', async () => {
  const ck = await getCanvasKit()
  const { Solid, Dotted, Wavy } = ck.DecorationStyle
  const styles = (['SOLID', 'DOTTED', 'WAVY'] as const).map((name) =>
    textDecorationStyleValue(ck, name)
  )
  expect(styles).toEqual([Solid, Dotted, Wavy])
  expect(new Set(styles).size).toBe(3)
})

test('trimming a text to its capitals takes the room off both ends of its lines', async () => {
  const ck = await getCanvasKit()
  expect(textHeightBehaviorValue(ck, 'CAP_HEIGHT')).toBe(ck.TextHeightBehavior.DisableAll)
  expect(textHeightBehaviorValue(ck, 'NONE')).toBeUndefined()
})

test('the axes set on a text win over the ones its named style stands for', () => {
  const condensed = [
    { axis: 'wdth', value: 75 },
    { axis: 'wght', value: 420 }
  ]
  const heavy = { axis: 'wght', value: 830 }
  expect(textFontVariations([heavy])).toEqual([heavy])
  expect(textFontVariations(undefined, condensed)).toEqual(condensed)
  expect(textFontVariations([heavy], condensed)).toEqual([condensed[0], heavy])
  for (const none of [
    textFontVariations(undefined),
    textFontVariations([]),
    textFontVariations([], [])
  ])
    expect(none).toBeUndefined()
})

test('font features are named in lower case and turned on or off', () => {
  const given = [
    { tag: 'TNUM', enabled: true },
    { tag: 'KERN', enabled: false }
  ]
  expect(textFontFeatures(given)).toEqual([
    { name: 'tnum', value: 1 },
    { name: 'kern', value: 0 }
  ])
  expect([textFontFeatures([]), textFontFeatures(undefined)]).toEqual([undefined, undefined])
})

test('a text waits for its own weight, not just any of its family', () => {
  const fontFamily = 'Only Some Weights'
  const heading = createDefaultNode(() => 'heading', 'TEXT', {
    text: 'Hi',
    fontFamily,
    fontWeight: 700
  })
  const renderer = {} as Parameters<typeof isNodeFontLoaded>[0]
  const loadedAfter = (style: string) => {
    fontManager.markLoaded(fontFamily, style, new ArrayBuffer(4))
    return isNodeFontLoaded(renderer, heading)
  }
  expect([loadedAfter('Regular'), loadedAfter('Bold')]).toEqual([false, true])
})
