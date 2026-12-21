/* eslint-disable max-lines -- text rendering scenarios share CanvasKit setup and fixtures */

import { describe, test, expect, spyOn } from 'bun:test'
import { join } from 'node:path'

import { expectDefined } from '#core-tests/helpers/assert'
import { expectRgbaPixels } from '#core-tests/helpers/canvas/pixels'
import { INK, solid, withStage } from '#core-tests/helpers/canvas/stage'
import { workspaceRoot } from '#core-tests/helpers/paths'

import {
  detectTextDirection,
  resolveTextDirection,
  SceneGraph,
  SkiaRenderer as SkiaRendererClass
} from '@kalka/core'
import { initCanvasKit } from '@kalka/core/io'
import type { SceneNode } from '@kalka/scene-graph'
import { createDefaultSourceMetadata } from '@kalka/scene-graph/node-defaults'

import {
  buildParagraph,
  isNodeFontLoaded,
  nodeFontReadiness,
  textVerticalOffset,
  type NodeFontReadiness
} from '#core/canvas/text'
import { renderText } from '#core/canvas/text/draw'
import { transformTextCase } from '#core/text/case'
import { fontManager } from '#core/text/fonts'
import { fontFaceDemand, fontResolver, missingGlyphOccurrences } from '#core/text/resolver'

function textNode(overrides: Partial<SceneNode> = {}): SceneNode {
  return {
    type: 'TEXT',
    text: 'Hello 你好',
    fontSize: 16,
    fontFamily: 'Arial',
    fontWeight: 400,
    italic: false,
    letterSpacing: 0,
    lineHeight: null,
    textAlignHorizontal: 'LEFT',
    textAlignVertical: 'TOP',
    textAutoResize: 'NONE',
    textDecoration: 'NONE',
    textDirection: 'AUTO',
    styleRuns: [],
    source: createDefaultSourceMetadata(),
    ...overrides
  } as SceneNode
}

async function createTextRenderer() {
  const ck = await initCanvasKit()
  const surface = expectDefined(ck.MakeSurface(400, 120), 'surface')
  const renderer = new SkiaRendererClass(ck, surface)
  return { renderer, surface }
}

describe('text case and vertical alignment', () => {
  test('transforms display text without changing the source', () => {
    expect(transformTextCase('hello WORLD', 'ORIGINAL')).toBe('hello WORLD')
    expect(transformTextCase('hello World', 'UPPER')).toBe('HELLO WORLD')
    expect(transformTextCase('Hello WORLD', 'LOWER')).toBe('hello world')
    expect(transformTextCase('hello WORLD 42nd', 'TITLE')).toBe('Hello World 42nd')
  })

  test('computes top, center, and bottom paragraph offsets', () => {
    expect(textVerticalOffset(textNode({ height: 100, textAlignVertical: 'TOP' }), 20)).toBe(0)
    expect(textVerticalOffset(textNode({ height: 100, textAlignVertical: 'CENTER' }), 20)).toBe(40)
    expect(textVerticalOffset(textNode({ height: 100, textAlignVertical: 'BOTTOM' }), 20)).toBe(80)
    expect(textVerticalOffset(textNode({ height: 10, textAlignVertical: 'BOTTOM' }), 20)).toBe(0)
  })
})

describe('what draws a text', () => {
  /** Draws `Hi` with a renderer that says its font is `readiness`, and tells what drew it. */
  async function drawnBy(readiness: NodeFontReadiness, props: Partial<SceneNode> = {}) {
    return withStage(async (stage) => {
      const { ck, renderer } = stage
      await renderer.loadFonts()
      renderer.nodeFontReadiness = () => readiness
      const build = spyOn(renderer, 'buildParagraph')
      // A picture that fills the box, unlike the text it stands for.
      const recorder = new ck.PictureRecorder()
      const paint = new ck.Paint()
      recorder.beginRecording(ck.LTRBRect(0, 0, 60, 40)).drawRect4f(0, 0, 60, 40, paint)
      const picture = recorder.finishRecordingAsPicture()
      const textPicture = picture.serialize()
      for (const made of [recorder, paint, picture]) made.delete()
      stage.add('TEXT', {
        text: 'Hi',
        width: 60,
        height: 40,
        fontSize: 20,
        fills: [solid(INK)],
        textPicture,
        ...props
      })
      const filled = stage.draw().count(([, , , alpha]) => alpha === 255)
      const by = { 0: 'nothing', 2400: 'picture' }[filled] ?? 'glyphs'
      return { by, paragraphs: build.mock.calls.length }
    })
  }

  test('its font, once loaded or replaced, before a picture sent along', async () => {
    expect(await drawnBy('ready')).toEqual({ by: 'glyphs', paragraphs: 1 })
    expect(await drawnBy('substituted')).toEqual({ by: 'glyphs', paragraphs: 1 })
  })

  test('nothing while its font is on its way, or when it is empty', async () => {
    expect(await drawnBy('pending')).toEqual({ by: 'nothing', paragraphs: 0 })
    expect(await drawnBy('ready', { text: '' })).toEqual({ by: 'nothing', paragraphs: 0 })
  })

  test('the picture sent along once no font can be found', async () => {
    expect(await drawnBy('exhausted')).toEqual({ by: 'picture', paragraphs: 0 })
  })

  test.each(['ready', 'substituted'] as const)(
    'the glyphs a file placed on a path, though its font is %s',
    async (readiness) => {
      const commandsBlob = new Uint8Array(1 + 3 * 9)
      const view = new DataView(commandsBlob.buffer)
      for (const [index, [x, y]] of [
        [0, 0],
        [1, 0],
        [0, 1]
      ].entries()) {
        commandsBlob[index * 9] = index === 0 ? 1 : 2
        view.setFloat32(index * 9 + 1, x, true)
        view.setFloat32(index * 9 + 5, y, true)
      }
      const drawn = await drawnBy(readiness, {
        textPathData: {
          network: { vertices: [], segments: [], regions: [] },
          normalizedSize: { x: 60, y: 40 },
          tValue: 0,
          forward: true
        },
        derivedTextGlyphs: [{ commandsBlob, x: 5, y: 30, rotation: 0, fontSize: 20 }]
      })
      expect(drawn).toEqual({ by: 'glyphs', paragraphs: 0 })
    }
  )
})

describe('paragraph font weights', () => {
  test('bold Inter paragraph is wider than regular Inter', async () => {
    const { renderer, surface } = await createTextRenderer()
    await renderer.loadFonts()
    const regular = await Bun.file(join(workspaceRoot(), 'public/Inter-Regular.ttf')).arrayBuffer()
    const bold = await Bun.file(join(workspaceRoot(), 'public/Inter-Bold.ttf')).arrayBuffer()
    fontManager.markLoaded('Inter', 'Regular', regular)
    fontManager.markLoaded('Inter', 'Bold', bold)

    const base = textNode({
      text: 'World largest design',
      fontFamily: 'Inter',
      fontSize: 64,
      width: 1000,
      height: 100,
      fontWeight: 400,
      italic: false
    })
    const regularParagraph = buildParagraph(renderer, base)
    const boldParagraph = buildParagraph(renderer, { ...base, fontWeight: 700 })

    expect(boldParagraph.getLongestLine()).toBeGreaterThan(regularParagraph.getLongestLine())
    regularParagraph.delete()
    boldParagraph.delete()
    surface.delete()
  })

  test('shapes italic text when only the regular family face is available', async () => {
    const { renderer, surface } = await createTextRenderer()
    await renderer.loadFonts()
    const regular = await Bun.file(join(workspaceRoot(), 'public/Inter-Regular.ttf')).arrayBuffer()
    fontManager.markLoaded('Inter', 'Regular', regular)
    const demand = fontFaceDemand('Inter', 'Regular Italic', 'Synthetic italic')
    fontResolver.reset(demand)
    fontResolver.exhaust(demand)
    const node = textNode({
      text: 'Synthetic italic',
      fontFamily: 'Inter',
      italic: true,
      width: 300,
      height: 40
    })

    expect(isNodeFontLoaded(renderer, node)).toBe(true)
    const paragraph = buildParagraph(renderer, node)
    paragraph.layout(300)
    expect(paragraph.getLongestLine()).toBeGreaterThan(0)

    paragraph.delete()
    fontResolver.reset(demand)
    surface.delete()
  })
})

describe('renderText headless visual', () => {
  test('detects base direction for Arabic and mixed text', () => {
    expect(detectTextDirection('مرحبا')).toBe('RTL')
    expect(resolveTextDirection('AUTO', 'مرحبا world')).toBe('RTL')
    expect(resolveTextDirection('AUTO', 'Hello مرحبا')).toBe('LTR')
    expect(resolveTextDirection('RTL', 'Hello')).toBe('RTL')
  })

  test('observes CanvasKit notdef glyphs for unsupported CJK text', async () => {
    const ck = await initCanvasKit()
    const fontProvider = ck.TypefaceFontProvider.Make()
    fontManager.attachProvider(ck, fontProvider)
    const interData = await Bun.file('public/Inter-Regular.ttf').arrayBuffer()
    fontProvider.registerFont(interData, 'Inter')
    fontManager.markLoaded('Inter', 'Regular', interData)
    const fallbackFamilies = fontManager.getCJKFallbackFamilies()
    const originalFallbacks = [...fallbackFamilies]
    fallbackFamilies.length = 0
    const surface = expectDefined(ck.MakeSurface(200, 50), 'CanvasKit surface')

    try {
      const renderer = new SkiaRendererClass(ck, surface)
      renderer.fontsLoaded = true
      renderer.fontProvider = fontProvider
      const paragraph = buildParagraph(
        renderer,
        textNode({ text: 'A𠀀B', fontFamily: 'Inter', fontWeight: 400 })
      )
      paragraph.layout(200)

      expect(missingGlyphOccurrences('A𠀀B', paragraph.getShapedLines())).toEqual([
        { character: '𠀀', utf16Start: 1 }
      ])
      paragraph.delete()
    } finally {
      fallbackFamilies.splice(0, fallbackFamilies.length, ...originalFallbacks)
      surface.delete()
    }
  })

  test('requests a CJK fallback for text whose face is substituted', async () => {
    const ck = await initCanvasKit()
    const fontProvider = ck.TypefaceFontProvider.Make()
    fontManager.attachProvider(ck, fontProvider)
    const interData = await Bun.file('public/Inter-Regular.ttf').arrayBuffer()
    fontManager.markLoaded('Inter', 'Regular', interData)
    const fallbackFamilies = fontManager.getCJKFallbackFamilies()
    const originalFallbacks = [...fallbackFamilies]
    fallbackFamilies.length = 0
    const fallbackPack = spyOn(fontManager, 'ensureFallbackPack').mockResolvedValue({})
    const face = fontFaceDemand('Undrawable Sans', 'Regular')
    fontResolver.exhaust(face)
    const surface = expectDefined(ck.MakeSurface(200, 50), 'CanvasKit surface')

    try {
      const renderer = new SkiaRendererClass(ck, surface)
      renderer.fontsLoaded = true
      renderer.fontProvider = fontProvider
      const node = textNode({ text: '按钮', fontFamily: 'Undrawable Sans', fontWeight: 400 })

      expect(nodeFontReadiness(renderer, node)).toBe('pending')
      await Promise.resolve()
      expect(fallbackPack).toHaveBeenCalled()
      expect(fallbackPack.mock.calls[0]?.[0]?.some((script) => script.startsWith('cjk'))).toBe(true)
    } finally {
      fallbackPack.mockRestore()
      fontResolver.reset(face)
      fallbackFamilies.splice(0, fallbackFamilies.length, ...originalFallbacks)
      surface.delete()
    }
  })

  test('does not require fallback families when the primary font covers CJK glyphs', async () => {
    const notoPath = join(workspaceRoot(), 'tests/fixtures/fonts/NotoSansSC-Regular.ttf')
    const notoData = await Bun.file(notoPath).arrayBuffer()
    fontManager.markLoaded('Noto Sans SC', 'Regular', notoData)
    const fallbackFamilies = fontManager.getCJKFallbackFamilies()
    const originalFallbacks = [...fallbackFamilies]
    fallbackFamilies.length = 0

    try {
      const loaded = isNodeFontLoaded(
        { fontProvider: {}, fontsLoaded: true } as never,
        textNode({ text: '你好世界', fontFamily: 'Noto Sans SC', fontWeight: 400 })
      )

      expect(loaded).toBe(true)
    } finally {
      fallbackFamilies.splice(0, fallbackFamilies.length, ...originalFallbacks)
    }
  })

  test('renders CJK text via fallback font through paragraph shaper', async () => {
    const ck = await initCanvasKit()
    const fontProvider = ck.TypefaceFontProvider.Make()
    fontManager.attachProvider(ck, fontProvider)

    const interData = await Bun.file('public/Inter-Regular.ttf').arrayBuffer()
    fontManager.markLoaded('Inter', 'Regular', interData)

    const notoPath = join(workspaceRoot(), 'tests/fixtures/fonts/NotoSansSC-Regular.ttf')
    const notoData = await Bun.file(notoPath).arrayBuffer()
    fontManager.markLoaded('Noto Sans SC', 'Regular', notoData)
    fontManager.setCJKFallbackFamily('Noto Sans SC')
    for (let attempt = 0; attempt < 5; attempt++) {
      fontManager.markLoaded('Noto Sans SC', 'Regular', notoData)
    }

    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const node = graph.createNode('TEXT', page.id, {
      text: '你好世界',
      fontFamily: 'Inter',
      fontSize: 32,
      fontWeight: 400,
      width: 200,
      height: 50,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })

    const surface = expectDefined(ck.MakeSurface(200, 50), 'CanvasKit surface')
    const renderer = new SkiaRendererClass(ck, surface)
    renderer.dpr = 1
    renderer.fontsLoaded = true
    renderer.fontProvider = fontProvider

    const canvas = surface.getCanvas()
    canvas.clear(ck.WHITE)
    renderText(renderer, canvas, expectDefined(graph.getNode(node.id), 'text node'))
    surface.flush()

    const image = surface.makeImageSnapshot()
    const encoded = expectDefined(image.encodeToBytes(ck.ImageFormat.PNG, 100), 'encoded PNG')
    image.delete()
    surface.delete()

    expect(encoded.length).toBeGreaterThan(200)

    const decodedImage = expectDefined(ck.MakeImageFromEncoded(encoded), 'decoded PNG image')
    const pixels = expectRgbaPixels(
      decodedImage.readPixels(0, 0, {
        width: 200,
        height: 50,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      }),
      'decoded CJK pixels'
    )
    decodedImage.delete()

    let darkPixels = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] < 128 && pixels[i + 1] < 128 && pixels[i + 2] < 128) {
        darkPixels++
      }
    }
    // CJK characters are dense — should have many dark pixels if rendering correctly
    // Tofu boxes would have far fewer (just outlines)
    expect(darkPixels).toBeGreaterThan(500)
  })

  test('renders linear gradient text through the canvas scene fill path', async () => {
    const ck = await initCanvasKit()
    const fontProvider = ck.TypefaceFontProvider.Make()
    fontManager.attachProvider(ck, fontProvider)

    const interData = await Bun.file('public/Inter-Regular.ttf').arrayBuffer()
    fontProvider.registerFont(interData, 'Inter')
    fontManager.markLoaded('Inter', 'Regular', interData)

    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const node = graph.createNode('TEXT', page.id, {
      text: 'OPEN',
      fontFamily: 'Inter',
      fontSize: 64,
      fontWeight: 400,
      width: 220,
      height: 80,
      fills: [
        {
          type: 'GRADIENT_LINEAR',
          opacity: 1,
          visible: true,
          color: { r: 1, g: 0, b: 0, a: 1 },
          gradientStops: [
            { position: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
            { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }
          ],
          gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
        }
      ]
    })

    const surface = expectDefined(ck.MakeSurface(220, 80), 'CanvasKit surface')
    const renderer = new SkiaRendererClass(ck, surface)
    renderer.dpr = 1
    renderer.fontsLoaded = true
    renderer.fontProvider = fontProvider

    const canvas = surface.getCanvas()
    canvas.clear(ck.WHITE)
    renderer.renderNode(canvas, graph, node.id)
    surface.flush()

    const image = surface.makeImageSnapshot()
    const pixels = expectRgbaPixels(
      image.readPixels(0, 0, {
        width: 220,
        height: 80,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      }),
      'gradient text pixels'
    )
    image.delete()
    surface.delete()

    let redTextPixels = 0
    let blueTextPixels = 0
    for (let y = 0; y < 80; y++) {
      for (let x = 0; x < 220; x++) {
        const i = (y * 220 + x) * 4
        const r = pixels[i]
        const g = pixels[i + 1]
        const b = pixels[i + 2]
        if (g > 220) continue
        // Figma's identity transform runs left to right: the first stop, red, is on the left.
        if (x < 110 && r > b + 40) redTextPixels++
        if (x >= 110 && b > r + 40) blueTextPixels++
      }
    }

    expect(redTextPixels).toBeGreaterThan(40)
    expect(blueTextPixels).toBeGreaterThan(40)
  })

  test('renders Arabic text via fallback font through paragraph shaper', async () => {
    const ck = await initCanvasKit()
    const fontProvider = ck.TypefaceFontProvider.Make()
    fontManager.attachProvider(ck, fontProvider)

    const interData = await Bun.file('public/Inter-Regular.ttf').arrayBuffer()
    fontProvider.registerFont(interData, 'Inter')
    fontManager.markLoaded('Inter', 'Regular', interData)

    const arabicPath = join(workspaceRoot(), 'tests/fixtures/fonts/NotoNaskhArabic-Regular.ttf')
    const arabicData = await Bun.file(arabicPath).arrayBuffer()
    fontProvider.registerFont(arabicData, 'Noto Naskh Arabic')
    fontManager.setArabicFallbackFamily('Noto Naskh Arabic')

    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const node = graph.createNode('TEXT', page.id, {
      text: 'مرحبا بالعالم',
      textDirection: 'AUTO',
      fontFamily: 'Inter',
      fontSize: 32,
      fontWeight: 400,
      width: 220,
      height: 60,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })

    const surface = expectDefined(ck.MakeSurface(220, 60), 'CanvasKit surface')
    const renderer = new SkiaRendererClass(ck, surface)
    renderer.dpr = 1
    renderer.fontsLoaded = true
    renderer.fontProvider = fontProvider

    const canvas = surface.getCanvas()
    canvas.clear(ck.WHITE)
    renderText(renderer, canvas, expectDefined(graph.getNode(node.id), 'text node'))
    surface.flush()

    const image = surface.makeImageSnapshot()
    const encoded = expectDefined(image.encodeToBytes(ck.ImageFormat.PNG, 100), 'encoded PNG')
    image.delete()
    surface.delete()

    expect(encoded.length).toBeGreaterThan(200)

    const decodedImage = expectDefined(ck.MakeImageFromEncoded(encoded), 'decoded PNG image')
    const pixels = expectRgbaPixels(
      decodedImage.readPixels(0, 0, {
        width: 220,
        height: 60,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      }),
      'decoded text pixels'
    )
    decodedImage.delete()

    let darkPixels = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] < 128 && pixels[i + 1] < 128 && pixels[i + 2] < 128) {
        darkPixels++
      }
    }
    expect(darkPixels).toBeGreaterThan(450)
  })
})
