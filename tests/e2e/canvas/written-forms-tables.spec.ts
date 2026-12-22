import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

const PAGE = `<style>body{margin:0;padding:32px;font:16px/1.5 Arial;background:#fff}input,select{display:block;width:260px;padding:8px 12px;margin:8px 0;border:1px solid #ccc;font:inherit}table{border-collapse:collapse;width:600px}td,th{padding:8px 12px;border-bottom:1px solid #ddd;text-align:left}</style>
<form><input name="name" placeholder="Your name"><input value="Lyon"><select><option>Rye</option><option selected>Wheat</option></select></form>
<table><thead><tr><th>Loaf</th><th>Price</th></tr></thead><tbody><tr><td>Oat</td><td>4 €</td></tr><tr><td>Corn</td><td></td></tr></tbody></table>`

async function open(page: Page) {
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
    PAGE
  )
  await canvas.waitForRender()
  return canvas
}

/** What the page says after its styles. */
const code = (page: Page) =>
  page.evaluate(() => {
    const graph = window.kalka?.getStore?.().graph
    const artboard = [...(graph?.getAllNodes() ?? [])].find(({ written }) => written)
    return artboard?.written?.html.split('</style>').at(-1)?.trim() ?? ''
  })

/** Where an element of the drawn page is on the screen. */
const box = (page: Page, selector: string) =>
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
const select = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
    const id = frame?.contentDocument?.querySelector<HTMLElement>(selector)?.dataset.kalkaId
    if (!id) throw new Error(`No layer is drawn as ${selector}`)
    window.kalka?.getStore?.().select([id])
  }, selector)

/** Double-clicks until what is under the pointer is being typed in, then types over it. */
async function typeOver(page: Page, selector: string, words: string) {
  const { x, y, height } = await box(page, selector)
  const isTyping = () =>
    page.evaluate(() => Boolean(window.kalka?.getStore?.().state.editingTextId))
  await expect(async () => {
    if (!(await isTyping())) await page.mouse.dblclick(x + 20, y + height / 2)
    await expect.poll(isTyping, { timeout: 800 }).toBe(true)
  }).toPass()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(words)
  await page.keyboard.press('Escape')
}

test('typing in fields and cells writes in their code', async ({ page }) => {
  const canvas = await open(page)
  await typeOver(page, 'input[name=name]', 'Full name')
  await expect.poll(() => code(page)).toContain('<input name="name" placeholder="Full name">')
  await typeOver(page, 'input[value]', 'Paris')
  await expect.poll(() => code(page)).toContain('<input value="Paris">')
  await typeOver(page, 'select', 'Spelt')
  await expect
    .poll(() => code(page))
    .toContain('<option>Rye</option><option selected>Spelt</option>')
  await typeOver(page, 'td', 'Barley')
  await expect.poll(() => code(page)).toContain('<td>Barley</td><td>4 €</td>')
  await typeOver(page, 'tr:last-child td:last-child', '5 €')
  await expect.poll(() => code(page)).toContain('<td>Corn</td><td>5 €</td>')
  canvas.assertNoErrors()
})

test('the panel sets up a field', async ({ page }) => {
  const canvas = await open(page)
  const section = page.getByTestId('field-section')
  await select(page, 'input[name=name]')
  await section.locator('[data-property=field-placeholder]').fill('First name')
  await page.keyboard.press('Enter')
  await section.locator('[data-property=field-required]').click()
  await expect
    .poll(() => code(page))
    .toContain('<input name="name" placeholder="First name" required>')

  await select(page, 'select')
  await section.getByRole('textbox', { name: 'Add option' }).fill('Spelt')
  await page.keyboard.press('Enter')
  await expect(section.getByRole('button', { name: 'Show this option' })).toHaveCount(3)
  await section.getByRole('button', { name: 'Show this option' }).last().click()
  await expect
    .poll(() => code(page))
    .toContain('<option>Rye</option><option>Wheat</option><option selected>Spelt</option>')
  canvas.assertNoErrors()
})

test('rows and columns come and go, and undo brings the code back', async ({ page }) => {
  const canvas = await open(page)
  const before = await code(page)
  await select(page, 'td')
  await page.locator('[data-table-action=row-below]').click()
  await expect.poll(() => code(page)).toContain('<td>4 €</td></tr><tr><td>Oat</td><td>4 €</td>')

  const { x, y } = await box(page, 'td')
  await page.mouse.click(x + 20, y + 15, { button: 'right' })
  await page.getByTestId('context-table').hover()
  await page.getByRole('menuitem', { name: 'Move column right' }).click()
  await expect.poll(() => code(page)).toContain('<th>Price</th><th>Loaf</th>')

  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => code(page)).toContain('<th>Loaf</th><th>Price</th>')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => code(page)).toBe(before)
  canvas.assertNoErrors()
})

test('dragging the edge of a cell resizes its column', async ({ page }) => {
  const canvas = await open(page)
  await select(page, 'td')
  const { x, y, width, height } = await box(page, 'td')
  await page.mouse.move(x + width, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width - 40, y + height / 2, { steps: 4 })
  await page.mouse.move(x + width - 80, y + height / 2, { steps: 4 })
  // The whole column follows the pointer.
  await expect.poll(async () => (await box(page, 'th')).width).toBeLessThan(width - 60)
  await page.mouse.up()
  await expect.poll(() => code(page)).toMatch(/<th style="box-sizing: border-box; width: \d+px;">/)
  await expect.poll(async () => (await box(page, 'th')).width).toBeCloseTo(width - 80, 0)
  canvas.assertNoErrors()
})

test('a field keeps its border when it is resized', async ({ page }) => {
  const canvas = await open(page)
  await select(page, 'input[value]')
  const { x, y, width, height } = await box(page, 'input[value]')
  await page.mouse.move(x + width, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width + 30, y + height / 2, { steps: 4 })
  await page.mouse.move(x + width + 60, y + height / 2, { steps: 4 })
  await page.mouse.up()
  await expect
    .poll(() => code(page))
    .toMatch(/<input value="Lyon" style="width: \d+px; box-sizing: border-box;">/)
  canvas.assertNoErrors()
})
