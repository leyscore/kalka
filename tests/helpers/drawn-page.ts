import { expect, type Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

/** Opens the app on a page kept as it is written. */
export async function openWrittenPage(page: Page, html: string) {
  // The icon list isn't what is tested, and a machine without a network can't fetch it.
  await page.route('https://api.iconify.design/**', (route) => route.fulfill({ json: {} }))
  await page.addInitScript(() => {
    if (window !== window.top) return
    // oxlint-disable-next-line kalka/no-direct-storage-access -- Seeds the page's own storage before the app loads.
    localStorage.setItem('kalka:written-html', 'true')
  })
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.evaluate(
    (html) => window.kalka?.test?.automation?.('tool', { name: 'write_html', args: { html } }),
    html
  )
  await canvas.waitForRender()
  return canvas
}

/** What the page says after its styles. */
export const writtenCode = (page: Page) =>
  page.evaluate(() => {
    const graph = window.kalka?.getStore?.().graph
    const artboard = [...(graph?.getAllNodes() ?? [])].find(({ written }) => written)
    return artboard?.written?.html.split('</style>').at(-1)?.trim() ?? ''
  })

/** Where an element of the drawn page is on the screen. */
export const drawnBox = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
    const element = frame?.contentDocument?.querySelector(selector)
    const around = frame?.getBoundingClientRect()
    const within = element?.getBoundingClientRect()
    if (!around || !within) throw new Error(`Nothing is drawn as ${selector}`)
    const { width, height } = within
    return { x: around.x + within.x, y: around.y + within.y, width, height }
  }, selector)

/** Selects the layer an element of the page is. */
export const selectDrawn = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
    const id = frame?.contentDocument?.querySelector<HTMLElement>(selector)?.dataset.kalkaId
    if (!id) throw new Error(`No layer is drawn as ${selector}`)
    window.kalka?.getStore?.().select([id])
  }, selector)

/** Double-clicks until what is under the pointer is being typed in, then types over it. */
export async function typeOver(page: Page, selector: string, words: string) {
  const { x, y, width, height } = await drawnBox(page, selector)
  const isTyping = () =>
    page.evaluate(() => Boolean(window.kalka?.getStore?.().state.editingTextId))
  await expect(async () => {
    if (!(await isTyping())) await page.mouse.dblclick(x + Math.min(20, width / 2), y + height / 2)
    await expect.poll(isTyping, { timeout: 800 }).toBe(true)
  }).toPass()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(words)
  await page.keyboard.press('Escape')
}
