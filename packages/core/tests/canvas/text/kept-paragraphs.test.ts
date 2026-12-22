import { describe, expect, test } from 'bun:test'

import { solid, RED } from '#core-tests/helpers/canvas/stage'
import { loadInter } from '#core-tests/helpers/text'
import type { Paragraph } from 'canvaskit-wasm'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { buildParagraph, nodeFontReadiness } from '#core/canvas/text'
import type { ParagraphNode } from '#core/canvas/text/paragraph-inputs'
import { TextPreparationCache } from '#core/canvas/text/preparation-cache'
import { getCanvasKit } from '#core/canvaskit'
import { fontManager } from '#core/text/fonts'

const WORDS = 'Twelve words'

type Kept = Awaited<ReturnType<typeof keeping>>

/** A text and a cache for it, which counts the paragraphs it has to shape. */
async function keeping(limits: [paragraphs: number, letters?: number]) {
  const ck = await getCanvasKit()
  const provider = ck.TypefaceFontProvider.Make()
  const cache = new TextPreparationCache(...limits)
  const graph = new SceneGraph()
  const text = graph.createNode('TEXT', graph.getPages()[0].id, { text: WORDS, width: 90 })
  const shaped: Paragraph[] = []
  const fonts = (generation = 1) => ({ provider, generation })
  const shape = () => {
    const builder = ck.ParagraphBuilder.MakeFromFontProvider(
      new ck.ParagraphStyle({ textStyle: {} }),
      provider
    )
    builder.addText(text.text)
    const paragraph = builder.build()
    builder.delete()
    shaped.push(paragraph)
    return paragraph
  }
  return {
    ck,
    cache,
    graph,
    text,
    shaped,
    fonts,
    shape,
    edit: (changes: Partial<SceneNode>) => graph.updateNodePreview(text.id, changes),
    draw: (variant = 'black', with_ = fonts()) =>
      cache.use(text, variant, with_, shape, () => null),
    /** Which of the paragraphs shaped so far are still held. */
    held: () => shaped.map((paragraph) => !paragraph.isDeleted())
  }
}

async function withKept(
  run: (kept: Kept) => void | Promise<void>,
  limits: [paragraphs: number, letters?: number] = [6]
) {
  const kept = await keeping(limits)
  try {
    await run(kept)
  } finally {
    kept.cache.clear()
    kept.fonts().provider.delete()
  }
}

describe('a paragraph kept between draws', () => {
  test('is drawn again wherever its layer goes', () =>
    withKept(({ draw, edit, held }) => {
      draw()
      edit({ x: 9, y: -4, rotation: 12, opacity: 0.4, fills: [solid(RED)] })
      draw()
      expect(held()).toEqual([true])
    }))

  // Typed so that an input added to paragraphs has to be added here too.
  const edits: ParagraphNode = {
    text: 'Other words',
    fontFamily: 'Serif',
    fontSize: 31,
    fontWeight: 300,
    italic: true,
    fontFeatures: [{ tag: 'smcp', enabled: true }],
    fontVariations: [{ axis: 'opsz', value: 9 }],
    textLanguage: 'tr',
    textDirection: 'RTL',
    textCase: 'LOWER',
    letterSpacing: -1,
    lineHeight: 17,
    textAlignHorizontal: 'RIGHT',
    leadingTrim: 'CAP_HEIGHT',
    textDecoration: 'STRIKETHROUGH',
    textDecorationStyle: 'DOTTED',
    textDecorationThickness: 3,
    textDecorationFills: [solid(RED)],
    textTruncation: 'ENDING',
    maxLines: 1,
    textAutoResize: 'HEIGHT',
    width: 70,
    height: 11,
    styleRuns: [{ start: 1, length: 2, style: { italic: true } }]
  }
  test.each(Object.entries(edits))('is shaped anew once its %s changes', (field, value) =>
    withKept(({ draw, edit, held }) => {
      draw()
      edit({ [field]: value })
      draw()
      draw()
      expect(held()).toEqual([false, true])
    })
  )

  test('is one of several for a text drawn in several ways', () =>
    withKept(({ draw, held }) => {
      for (const variant of ['black', 'white', 'black', 'white']) draw(variant)
      expect(held()).toEqual([true, true])
    }))

  test('keeps what was seen of its letters, until the fonts change', () =>
    withKept(({ cache, ck, text, shape, fonts, held }) => {
      const other = ck.TypefaceFontProvider.Make()
      /** What was noted on the paragraph before; notes that nothing is missing. */
      const look = (from: ReturnType<typeof fonts>) =>
        cache.use(text, 'letters', from, shape, (prepared) => {
          const before = prepared.missingGlyphs
          prepared.missingGlyphs = []
          return before
        })
      expect([look(fonts(1)), look(fonts(1))]).toEqual([undefined, []])
      expect(look(fonts(2))).toBeUndefined()
      expect(look({ provider: other, generation: 2 })).toBeUndefined()
      expect(held()).toEqual([false, false, true])
      cache.clear()
      other.delete()
    }))

  test('goes when it was used the longest ago and there are too many', () =>
    withKept(
      ({ draw, held }) => {
        for (const variant of ['a', 'b', 'a', 'c']) draw(variant)
        expect(held()).toEqual([true, false, true])
      },
      [2]
    ))

  test('goes when the texts kept are too long together', () =>
    withKept(
      ({ draw, held }) => {
        for (const variant of ['a', 'b', 'b']) draw(variant)
        expect(held()).toEqual([false, true])
      },
      [6, WORDS.length * 2 - 1]
    ))

  test('goes with its layer, or with all the others', () =>
    withKept(({ cache, draw, text, held }) => {
      draw('a')
      draw('b')
      cache.deleteNode('another layer')
      expect(held()).toEqual([true, true])
      cache.deleteNode(text.id)
      expect(held()).toEqual([false, false])
      draw('a')
      cache.clear()
      cache.clear()
      expect(held()).toEqual([false, false, false])
    }))

  test('is not kept when it is too long, and is freed even when drawing it fails', () =>
    withKept(
      ({ cache, text, draw, fonts, shape, shaped, held }) => {
        draw()
        const fail = () => {
          expect(shaped.at(-1)?.isDeleted()).toBe(false)
          throw new Error('No canvas')
        }
        expect(() => cache.use(text, 'black', fonts(), shape, fail)).toThrow('No canvas')
        expect(held()).toEqual([false, false])
      },
      [6, WORDS.length - 1]
    ))
})

describe('knowing that a text has all its letters', () => {
  const known = ({ cache, text, fonts }: Kept, generation = 1) =>
    cache.hasGlyphCoverage(text, fonts(generation))
  const learn = ({ cache, text, draw }: Kept) => {
    draw()
    cache.recordGlyphCoverage(text)
  }

  test('lasts while the fonts are the same', () =>
    withKept((kept) => {
      expect(known(kept)).toBe(false)
      learn(kept)
      expect([known(kept), known(kept, 2)]).toEqual([true, false])
      const provider = kept.ck.TypefaceFontProvider.Make()
      expect(kept.cache.hasGlyphCoverage(kept.text, { provider, generation: 1 })).toBe(false)
      provider.delete()
      kept.draw('black', kept.fonts(2))
      expect(known(kept, 2)).toBe(false)
    }))

  test('lasts through a move or a resize, unless the text is cut short to fit', () =>
    withKept((kept) => {
      learn(kept)
      kept.edit({ x: 3, rotation: 80 })
      kept.edit({ width: 44 })
      kept.cache.deleteNode(kept.text.id, { keepShaping: true })
      expect(known(kept)).toBe(true)
      kept.edit({ textTruncation: 'ENDING' })
      expect(known(kept)).toBe(false)
      learn(kept)
      expect(known(kept)).toBe(true)
      kept.edit({ width: 33 })
      expect(known(kept)).toBe(false)
    }))

  test('is lost when the layer is dropped, or more layers than the cache can hold', () =>
    withKept(
      (kept) => {
        learn(kept)
        kept.cache.deleteNode(kept.text.id)
        expect(known(kept)).toBe(false)
        learn(kept)
        kept.cache.deleteNode('one')
        kept.cache.deleteNode('two')
        expect(known(kept)).toBe(true)
        kept.cache.deleteNode('three')
        expect(known(kept)).toBe(false)
      },
      [2]
    ))
})

test('a text is measured once for each width it is laid out at', () =>
  withKept((kept) => {
    const { cache, text, fonts, edit, draw } = kept
    const measured: number[] = []
    const measure = (width: number, generation = 1) =>
      cache.measure(text, width, fonts(generation), () => {
        measured.push(width)
        return { width, height: text.text.length }
      })
    for (const width of [90, 50, 90, 50]) measure(width)
    expect(measured).toEqual([90, 50])

    // Neither a new box nor drawing in it changes how wide the words are.
    edit({ width: 60, height: 20 })
    cache.deleteNode(text.id, { keepShaping: true })
    draw()
    edit({ width: 61 })
    draw()
    expect(kept.shaped).toHaveLength(2)
    expect(measure(90)).toEqual({ width: 90, height: WORDS.length })
    expect(measured).toHaveLength(2)

    edit({ text: 'Two words' })
    expect(measure(90).height).toBe(9)
    cache.deleteNode(text.id)
    measure(90)
    measure(90, 2)
    expect(measured).toEqual([90, 50, 90, 90, 90])

    // Widths that keep coming do not pile up: the first ones are forgotten.
    for (let width = 100; width < 116; width++) measure(width, 2)
    measured.length = 0
    measure(90, 2)
    expect(measured).toEqual([90])
  }))

test('looking for letters in more texts than fit does not shape them again and again', () =>
  withKept(async ({ ck, cache, graph, text, fonts }) => {
    await loadInter()
    const { provider } = fonts()
    const inter = await fontManager.fetchBundledFont('/Inter-Regular.ttf')
    if (!inter) throw new Error('Inter comes with Kalka')
    provider.registerFont(inter, 'Inter')
    let shapings = 0
    const { MakeFromFontProvider } = ck.ParagraphBuilder
    const counting = {
      ...ck,
      ParagraphBuilder: {
        ...ck.ParagraphBuilder,
        MakeFromFontProvider: (...given: Parameters<typeof MakeFromFontProvider>) => {
          shapings++
          return MakeFromFontProvider.apply(ck.ParagraphBuilder, given)
        }
      }
    }
    const renderer = {
      ck: counting,
      fontProvider: provider,
      fontsLoaded: true,
      textPreparationCache: cache
    }
    const page = text.parentId ?? ''
    const words = { fontFamily: 'Inter', fontWeight: 400, width: 80, height: 20 }
    const texts = ['One', 'Two', 'Three', 'Four'].map((word) =>
      graph.createNode('TEXT', page, { ...words, text: word })
    )
    /** Draws every text and counts the paragraphs shaped for it. */
    const frame = () => {
      const before = shapings
      for (const layer of texts) {
        expect(nodeFontReadiness(renderer, layer)).toBe('ready')
        const now = fonts(fontManager.generation())
        cache.use(
          layer,
          'black',
          now,
          () => buildParagraph(renderer, layer),
          () => null
        )
      }
      return shapings - before
    }
    // Once to look at the letters and once to draw, in room for 6.
    expect(frame()).toBe(8)
    frame()
    expect(frame()).toBe(0)
    cache.deleteNode(texts[2].id)
    expect(frame()).toBe(2)
    graph.updateNodePreview(texts[1].id, { text: 'Deux' })
    expect(frame()).toBe(2)
    cache.clear()
    expect(frame()).toBe(8)
  }))
