import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

const PAGE = `<style>
  body { margin: 0; padding: 40px; font: 16px/1.5 Arial; background: #fff }
  .card { padding: 24px; background: #eeeeee }
  .btn { display: inline-block; padding: 12px 20px; background: #111111; color: #ffffff }
  .btn:hover { background-color: #ff0000 }
  .card:hover h1 { color: #0000ff }
  @media (max-width: 600px) { .card { padding: 8px } }
</style>
<div class="card"><h1>Bread</h1><a class="btn" href="/">Buy</a></div>
<a class="btn" href="/">Visit</a>`

async function write(page: Page) {
  // The icon list isn't what is tested, and a machine without a network can't fetch it.
  await page.route('https://api.iconify.design/**', (route) => route.fulfill({ json: {} }))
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

/** Selects the first layer that draws `selector` in the artboard. */
function select(page: Page, selector: string) {
  return page.evaluate((selector) => {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
    const id = frame?.contentDocument?.querySelector(selector)?.getAttribute('data-kalka-id')
    if (id) window.kalka?.getStore?.().select([id])
  }, selector)
}

function code(page: Page) {
  return page.evaluate(() => {
    const graph = window.kalka?.getStore?.().graph
    return graph && [...graph.getAllNodes()].find((node) => node.written)?.written?.html
  })
}

/** Computed CSS in the page the canvas shows for the open state. */
function previewed(page: Page, selector: string, property: string, pseudo?: string) {
  return page.evaluate(
    ([selector, property, pseudo]) => {
      const frame = document.querySelector<HTMLIFrameElement>(
        '[data-test-id="state-preview"] iframe'
      )
      const element = frame?.contentDocument?.querySelector(selector)
      const style = element && frame?.contentWindow?.getComputedStyle(element, pseudo)
      return style ? style.getPropertyValue(property) : null
    },
    [selector, property, pseudo] as const
  )
}

/** The section that lists the states of the selected layer. */
const statesOf = (page: Page) => page.getByTestId('page-states-section')

/** Opens the state of the selected layer called `name`. */
const open = (page: Page, name: string) =>
  statesOf(page).getByRole('button', { name, exact: true }).click()

/** Adds what the menus call `choices`, one after the other: a state, or a property of one. */
async function add(page: Page, menu: 'state-add' | 'state-add-property', choice: string) {
  await statesOf(page).getByTestId(menu).click()
  await page.getByTestId(choice).click()
}

test('a hover is seen, changed and undone from the panel', async ({ page }) => {
  const canvas = await write(page)
  await select(page, '.btn')
  await open(page, 'Hover')
  // The canvas shows the button under the pointer, and the card around it with it.
  await expect.poll(() => previewed(page, '.btn', 'background-color')).toBe('rgb(255, 0, 0)')
  expect(await previewed(page, 'h1', 'color')).toBe('rgb(0, 0, 255)')
  expect(await previewed(page, 'body > .btn', 'background-color')).toBe('rgb(17, 17, 17)')
  await expect(statesOf(page).getByText('Also changes 1 other layer')).toBeVisible()

  const hex = statesOf(page).getByTestId('color-hex-input')
  await hex.fill('00ff00')
  await hex.press('Enter')
  await expect.poll(() => previewed(page, '.btn', 'background-color')).toBe('rgb(0, 255, 0)')
  await add(page, 'state-add-property', 'state-add-opacity')
  await expect.poll(() => previewed(page, '.btn', 'opacity')).toBe('0.8')
  expect(await code(page)).toMatch(/\.btn:hover \{ background-color: [^;]+; opacity: 0\.8 \}/)

  await page.evaluate(() => window.kalka?.getStore?.().undo.undo())
  await page.evaluate(() => window.kalka?.getStore?.().undo.undo())
  await expect.poll(() => code(page)).toBe(PAGE)
  await expect.poll(() => previewed(page, '.btn', 'background-color')).toBe('rgb(255, 0, 0)')
  canvas.assertNoErrors()
})

test('a color shows on the canvas while it is picked, and is written once it is', async ({
  page
}) => {
  const canvas = await write(page)
  await select(page, '.btn')
  await open(page, 'Hover')
  await expect.poll(() => previewed(page, '.btn', 'background-color')).toBe('rgb(255, 0, 0)')
  await statesOf(page).getByRole('button', { name: 'Edit color' }).click()
  const area = page.locator('.cursor-crosshair').first()
  await area.click({ position: { x: 20, y: 60 } })
  await expect.poll(() => previewed(page, '.btn', 'background-color')).not.toBe('rgb(255, 0, 0)')
  expect(await code(page)).toBe(PAGE)
  const picked = await previewed(page, '.btn', 'background-color')
  await page.getByText('Pages', { exact: true }).click()
  await expect.poll(() => code(page)).not.toBe(PAGE)
  expect(await previewed(page, '.btn', 'background-color')).toBe(picked)
  canvas.assertNoErrors()
})

test('a layer is given a look of its own on a phone', async ({ page }) => {
  const canvas = await write(page)
  await select(page, '.btn')
  await add(page, 'state-add', 'state-screen-600')
  // Nothing is written until something changes.
  await expect.poll(() => previewed(page, '.card', 'padding-top')).toBe('8px')
  expect(await code(page)).toBe(PAGE)
  await add(page, 'state-add-property', 'state-add-width')
  await expect.poll(() => code(page)).toContain('.btn-2 { width: 100%; }')
  // As wide as the card in a window of 600 pixels, its own padding beside it.
  await expect.poll(() => previewed(page, '.btn', 'width')).toBe('504px')
  await open(page, 'Phone, up to 600 px')
  await expect(page.getByTestId('state-preview')).toHaveCount(0)
  canvas.assertNoErrors()
})

test('what is drawn after a layer is a layer of the page at once', async ({ page }) => {
  const canvas = await write(page)
  await select(page, '.btn')
  const width = () =>
    page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      const [id] = store?.state.selectedIds ?? []
      return id ? (store?.graph.getNode(id)?.width ?? 0) : 0
    })
  const before = await width()
  await add(page, 'state-add', 'state-after')
  await expect.poll(() => code(page)).toContain('.btn-2::after { content: "→"; }')
  await expect.poll(width).toBeGreaterThan(before)
  const content = statesOf(page).getByLabel('Content', { exact: true })
  await expect(content).toHaveValue('→')
  await content.fill('new')
  await content.press('Enter')
  await expect.poll(() => code(page)).toContain('content: "new"')
  await statesOf(page).getByRole('button', { name: 'Remove After the content' }).click()
  await expect.poll(() => code(page)).not.toContain('::after')
  await expect.poll(width).toBe(before)
  canvas.assertNoErrors()
})

test('a button painted anew keeps its hover', async ({ page }) => {
  const canvas = await write(page)
  await select(page, '.btn')
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const [id] = store?.state.selectedIds ?? []
    const fill = store?.graph.getNode(id)?.fills[0]
    if (id && fill)
      store?.updateNodeWithUndo(
        id,
        { fills: [{ ...fill, color: { r: 0, g: 0, b: 0.5, a: 1 } }] },
        'Fill'
      )
  })
  await expect.poll(() => code(page)).toContain('#ff0000 !important')
  await open(page, 'Hover')
  await expect.poll(() => previewed(page, '.btn', 'background-color')).toBe('rgb(255, 0, 0)')
  canvas.assertNoErrors()
})
