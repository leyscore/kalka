import { expect, test, type Page } from '@playwright/test'
import { unzipSync, zipSync } from 'fflate'

import { ClipboardDesk } from '#tests/helpers/editor/clipboard'
import { OpenDocuments } from '#tests/helpers/editor/documents'
import { EditorSession } from '#tests/helpers/editor/session'
import { openEditor } from '#tests/helpers/open-editor'
import { writePage } from '#tests/helpers/written-html'

/** A page that says its colors with variables: in its rules, in `style`, and as a fallback. */
const PAGE = `<style>:root { --panel: #121213; --line: #2a2a2e; --amber: #e3a154 }
.side { background: var(--panel) }</style>
<main style="padding: 20px"><aside class="side" style="border: 2px solid var(--line); padding: 20px">
<div class="logo" style="background: var(--amber); width: 40px; height: 40px"></div>
<div class="glow" style="background: linear-gradient(var(--amber), var(--none, var(--line))); width: 40px; height: 40px"></div>
</aside></main>`

const COLORS = {
  side: ['rgb(18, 18, 19)', 'none', 'rgb(42, 42, 46)'],
  logo: ['rgb(227, 161, 84)', 'none'],
  glow: ['rgba(0, 0, 0, 0)', 'linear-gradient(rgb(227, 161, 84), rgb(42, 42, 46))']
}

/** What the canvas paints the three elements with, by class. */
const drawnColors = (page: Page) =>
  page.evaluate(() => {
    const frames = [...document.querySelectorAll<HTMLIFrameElement>('iframe[data-kalka-artboard]')]
    const paint = (name: string) => {
      const element = frames
        .map(({ contentDocument }) => contentDocument?.querySelector(`.${name}`))
        .find(Boolean)
      const style = element && element.ownerDocument.defaultView?.getComputedStyle(element)
      if (!style) return []
      const { backgroundColor, backgroundImage, borderTopWidth, borderTopColor } = style
      const border = borderTopWidth === '0px' ? [] : [borderTopColor]
      return [backgroundColor, backgroundImage, ...border]
    }
    return { side: paint('side'), logo: paint('logo'), glow: paint('glow') }
  })

const writtenCode = (page: Page) =>
  page.evaluate(() => {
    const nodes = window.kalka?.getStore?.().graph.getAllNodes() ?? []
    return [...nodes].flatMap(({ written }) => written?.html ?? [])
  })

/** Pastes HTML as copied from a code editor. */
const pastePage = (page: Page, html: string) =>
  page.evaluate((html) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', html)
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }))
  }, html)

const ORIGINS = { 'an agent wrote': writePage, 'was pasted': pasteInEditor }

async function pasteInEditor(page: Page, html: string) {
  await openEditor(page)
  await pastePage(page, html)
}

async function openColors(page: Page, origin: keyof typeof ORIGINS) {
  const editor = new EditorSession(page)
  await ORIGINS[origin](page, PAGE)
  await expect.poll(() => drawnColors(page)).toEqual(COLORS)
  const [code] = await writtenCode(page)
  expect(code).toContain('style="background: var(--amber); width: 40px')
  return editor
}

for (const origin of ['an agent wrote', 'was pasted'] as const) {
  test(`a part of a page that ${origin} keeps its colors in another file`, async ({ page }) => {
    const editor = await openColors(page, origin)
    const clipboard = new ClipboardDesk(editor)
    await clipboard.allow()
    const side = await page.evaluate(() => {
      const nodes = window.kalka?.getStore?.().graph.getAllNodes() ?? []
      return [...nodes].find(({ htmlClasses }) => htmlClasses.includes('side'))?.id ?? ''
    })
    await editor.select(side)
    await clipboard.copy()

    await new OpenDocuments(page).startNew()
    await expect.poll(() => editor.layers()).toEqual([])
    // The new document takes keys once it is the one being worked in.
    await page.getByText('Start from an empty canvas').click()
    await clipboard.paste()

    expect(await writtenCode(page)).toEqual([])
    await expect.poll(() => drawnColors(page)).toEqual(COLORS)
  })

  test(`a .fig another app saved keeps the colors of a page that ${origin}`, async ({ page }) => {
    await openColors(page, origin)
    const saved = await page.evaluate(async () => {
      const path = '/@id/@kalka/core/io/formats/fig'
      const { exportFigFile } = await import(path)
      const file: Uint8Array = await exportFigFile(window.kalka?.getStore?.().graph)
      return [...file]
    })
    // Figma and Kalka 0.2.4 leave out the file with the page's code.
    const { 'kalka/pages.json': code, ...others } = unzipSync(new Uint8Array(saved))
    expect(code).toBeDefined()

    await new OpenDocuments(page).drop({ name: 'colors.fig', bytes: zipSync(others, { level: 0 }) })
    await expect.poll(() => writtenCode(page)).toEqual([])
    await expect.poll(() => drawnColors(page)).toEqual(COLORS)
  })
}
