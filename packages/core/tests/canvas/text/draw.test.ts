import { describe, expect, spyOn, test } from 'bun:test'

import { box } from '#core-tests/helpers/canvas/exported'
import { BLUE, fade, INK, RED, solid, withStage } from '#core-tests/helpers/canvas/stage'
import { loadInter, textLayer } from '#core-tests/helpers/text'
import type { CanvasKit } from 'canvaskit-wasm'

import { detectTextDirection, resolveTextDirection } from '@kalka/core'
import type { SceneNode } from '@kalka/scene-graph'

import { textVerticalOffset, type NodeFontReadiness } from '#core/canvas/text'
import { transformTextCase } from '#core/text/case'

const SIZE = { width: 60, height: 40 }

/** A picture of a text that is all ink, unlike any letters. */
function inkPicture(ck: CanvasKit): Uint8Array {
  const recorder = new ck.PictureRecorder()
  const paint = new ck.Paint()
  const { width, height } = SIZE
  recorder.beginRecording(ck.LTRBRect(0, 0, width, height)).drawRect4f(0, 0, width, height, paint)
  const picture = recorder.finishRecordingAsPicture()
  const bytes = picture.serialize()
  for (const used of [picture, paint, recorder]) used.delete()
  if (!bytes) throw new Error('The picture cannot be saved')
  return bytes
}

/** What draws a text that comes with a picture, when this is how far its font is. */
const drawnBy = (readiness: NodeFontReadiness, props: Partial<SceneNode> = {}) =>
  withStage(async (stage) => {
    const { ck, renderer } = stage
    await renderer.loadFonts()
    renderer.nodeFontReadiness = () => readiness
    const shape = spyOn(renderer, 'buildParagraph')
    const look = { ...SIZE, fontSize: 20, fills: [solid(INK)], textPicture: inkPicture(ck) }
    stage.add('TEXT', { text: 'Hi', ...look, ...props })
    const inked = stage.draw().count(([, , , alpha]) => alpha === 255)
    const paragraphs = shape.mock.calls.length
    if (inked === 0) return { by: 'nothing', paragraphs }
    return { by: inked === SIZE.width * SIZE.height ? 'picture' : 'letters', paragraphs }
  })

describe('a text is drawn', () => {
  test.each(['ready', 'substituted'] as const)(
    'with its font rather than its picture when the font is %s',
    async (readiness) => {
      expect(await drawnBy(readiness)).toEqual({ by: 'letters', paragraphs: 1 })
    }
  )

  test('with its picture when its font is nowhere', async () => {
    expect(await drawnBy('exhausted')).toEqual({ by: 'picture', paragraphs: 0 })
  })

  test('only when its font has come, and it says something', async () => {
    const nothing = { by: 'nothing', paragraphs: 0 }
    expect(await drawnBy('pending')).toEqual(nothing)
    expect(await drawnBy('ready', { text: '' })).toEqual(nothing)
  })

  test.each(['ready', 'substituted'] as const)(
    'where its file put it along a path, even when its font is %s',
    async (readiness) => {
      const drawn = await drawnBy(readiness, {
        derivedTextGlyphs: [
          { commandsBlob: box(0, 0, 1, 1), x: 5, y: 30, rotation: 0, fontSize: 20 }
        ],
        textPathData: {
          forward: true,
          tValue: 0,
          normalizedSize: { x: SIZE.width, y: SIZE.height },
          network: { vertices: [], segments: [], regions: [] }
        }
      })
      expect(drawn).toEqual({ by: 'letters', paragraphs: 0 })
    }
  )

  test('in the colors of its gradient, from left to right', async () => {
    await loadInter('Lettering')
    const [width, height] = [220, 80]
    const drawing = await withStage(
      async (stage) => {
        await stage.renderer.loadFonts()
        const words = { text: 'HALO', fontFamily: 'Lettering', fontSize: 64 }
        stage.add('TEXT', { ...words, width, height, fills: [fade(RED, BLUE)] })
        return stage.draw()
      },
      { width, height }
    )
    const middle = width / 2
    const inked = ([, , , alpha]: number[]) => alpha > 200
    const redder = (rgba: number[]) => inked(rgba) && rgba[0] > rgba[2] + 40
    const bluer = (rgba: number[]) => inked(rgba) && rgba[2] > rgba[0] + 40

    expect(drawing.count(redder, 0, middle)).toBeGreaterThan(100)
    expect(drawing.count(bluer, 0, middle)).toBe(0)
    expect(drawing.count(bluer, middle, width)).toBeGreaterThan(100)
    expect(drawing.count(redder, middle, width)).toBe(0)
  })
})

test.each([
  ['TOP', 0],
  ['CENTER', 40],
  ['BOTTOM', 80]
] as const)('a line of 20 px at the %s of a box of 100 is %d px down', (align, offset) => {
  const inBoxOf = (height: number) => textLayer('Hi', { height, textAlignVertical: align })
  expect(textVerticalOffset(inBoxOf(100), 20)).toBe(offset)
  // A text taller than its box starts at the top of it.
  expect(textVerticalOffset(inBoxOf(10), 20)).toBe(0)
})

test('a text can be shown in another case than it was typed in', () => {
  const typed = 'the 22nd of MAY'
  const shown = (['ORIGINAL', 'UPPER', 'LOWER', 'TITLE'] as const).map((textCase) =>
    transformTextCase(typed, textCase)
  )
  expect(shown).toEqual([typed, 'THE 22ND OF MAY', 'the 22nd of may', 'The 22nd Of May'])
})

test('a text is read in the direction of its first letters, unless it says otherwise', () => {
  expect(detectTextDirection('سلام')).toBe('RTL')
  expect(resolveTextDirection('AUTO', 'سلام everyone')).toBe('RTL')
  expect(resolveTextDirection('AUTO', 'Hello سلام')).toBe('LTR')
  expect(resolveTextDirection('RTL', 'Hello')).toBe('RTL')
})
