import { Buffer } from 'node:buffer'

import type { JSHandle, Page } from '@playwright/test'

import type { FontManager } from '#core/text/fonts'

import type { EditorSession } from '#tests/helpers/editor/session'
import { openEditor } from '#tests/helpers/editor/session'
import { mockFontsource } from '#tests/helpers/fonts/fontsource'
import { trackFontModuleResources } from '#tests/helpers/fonts/runtime'

const FIXTURES = '/tests/fixtures/fonts'

/** The font files these tests bring, by the family they stand for. */
export const FONT_FILES = {
  'Noto Sans CJK SC': `${FIXTURES}/NotoSansCJK-Test.otf`,
  'Noto Naskh Arabic': `${FIXTURES}/NotoNaskhArabic-Regular.ttf`,
  'Inter Variable': `${FIXTURES}/InterVariable-Latin.ttf`
} as const

export type FontFamily = keyof typeof FONT_FILES

/** What the app asked of the fonts that stand in for missing letters. */
interface FallbackLibrary {
  /** The scripts asked for so far, such as `cjk-sc`. */
  asked: string[]
  /** Hands the fonts over, to those who asked and to those who will. */
  deliver: () => void
}

/**
 * An editor on the bare canvas whose only fonts are the app's own and those a test brings in, so
 * that no font arrives from the network in the middle of a story.
 */
export class FontDesk {
  private constructor(
    readonly editor: EditorSession,
    /** The app's font manager, in the page. */
    readonly manager: JSHandle<FontManager>,
    /** Stands in for the download of the fonts that have the letters of other scripts. */
    readonly fallbacks: JSHandle<FallbackLibrary>
  ) {}

  /** Opens the editor. Fallback fonts arrive as soon as asked for, or when `late`, on delivery. */
  static async open(page: Page, { late = false } = {}): Promise<FontDesk> {
    await trackFontModuleResources(page)
    await mockFontsource(page, [])
    const editor = await openEditor(page, '/?test&no-chrome&no-rulers')
    const manager = await appFontManager(page)
    const fallbacks = await standInForFallbacks(manager, late)
    // CanvasKit, which draws pictures, only loads once something needs it.
    await page.evaluate(async () => {
      await window.kalka?.getStore?.()?.loadCanvasKit()
    })
    return new FontDesk(editor, manager, fallbacks)
  }

  /** Brings in a font, for each of the styles its file can draw. */
  async bring(family: FontFamily, styles = ['Regular']): Promise<void> {
    await this.manager.evaluate(
      async (manager, font) => {
        const file = await (await fetch(font.path)).arrayBuffer()
        for (const style of font.styles) manager.markLoaded(font.family, style, file)
      },
      { family, styles, path: FONT_FILES[family] }
    )
  }

  /** How far the fonts of a layer are: `ready`, `substituted` or still on their way. */
  readiness(id: string): Promise<string | undefined> {
    return this.editor.page.evaluate((layer) => {
      const store = window.kalka?.getStore?.()
      const node = store?.graph.getNode(layer)
      return node && store?.renderer?.nodeFontReadiness(node)
    }, id)
  }

  /** Loads the fonts of layers, as showing them does. */
  async load(ids: string[]): Promise<void> {
    await this.editor.page.evaluate(async (layers) => {
      const store = window.kalka?.getStore?.()
      await store?.loadFontsForNodes(layers)
      store?.renderer?.invalidateAllPictures()
      store?.requestRender()
    }, ids)
  }

  /** The picture of layers, at twice their size, as the app exports it. */
  async picture(ids: string[]): Promise<Buffer> {
    const png = await this.editor.page.evaluate(async (layers) => {
      const image = await window.kalka?.getStore?.()?.renderExportImage(layers, 2, 'PNG')
      return image && Array.from(image)
    }, ids)
    if (!png) throw new Error('The app exported no picture')
    return Buffer.from(png)
  }
}

/**
 * The font manager the app itself uses. The dev server adds a version to its address, so importing
 * its plain path would give a second one.
 */
function appFontManager(page: Page): Promise<JSHandle<FontManager>> {
  return page.evaluateHandle(async () => {
    const loaded = performance.getEntriesByType('resource').map(({ name }) => name)
    const address = loaded.find((name) => name.includes('/packages/core/src/text/fonts.ts'))
    if (!address) throw new Error('The app has not loaded its fonts yet')
    const module: { fontManager: FontManager } = await import(/* @vite-ignore */ address)
    return module.fontManager
  })
}

function standInForFallbacks(
  manager: JSHandle<FontManager>,
  late: boolean
): Promise<JSHandle<FallbackLibrary>> {
  const family: FontFamily = 'Noto Sans CJK SC'
  return manager.evaluateHandle(
    async (fonts, font) => {
      const file = await (await fetch(font.path)).arrayBuffer()
      const arrival = Promise.withResolvers<null>()
      const library = { asked: [] as string[], deliver: () => arrival.resolve(null) }
      if (!font.late) library.deliver()
      fonts.ensureFallbackPack = async (scripts = ['cjk', 'arabic']) => {
        if (scripts.length === 0) return {}
        library.asked.push(...scripts)
        await arrival.promise
        fonts.markLoaded(font.family, 'Regular', file, 'fallback')
        fonts.setCJKFallbackFamily(font.family)
        return Object.fromEntries(scripts.map((script) => [script, [font.family]]))
      }
      return library
    },
    { family, late, path: FONT_FILES[family] }
  )
}
