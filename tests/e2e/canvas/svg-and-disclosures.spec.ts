import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { drawnBox, selectDrawn, typeOver, writtenCode } from '#tests/helpers/drawn-page'
import { writePage } from '#tests/helpers/written-html'

const PAGE = `<style>body{margin:0;padding:32px;width:600px;font:16px/1.5 Arial;background:#fff}.icon{width:48px;height:48px;color:teal}details{border:1px solid #ddd;padding:12px}dialog{border:0;padding:24px;width:300px}</style>
<svg width="0" height="0" style="position:absolute"><symbol id="mark" viewBox="0 0 24 24"><path d="M4 4h16v16z" fill="currentColor"/></symbol></svg>
<svg id="chart" width="400" height="200" viewBox="0 0 200 100"><rect id="bar" x="10" y="20" width="30" height="60" fill="tomato"/><text id="label" x="120" y="50" text-anchor="middle" font-size="12">Sales</text></svg>
<svg class="icon"><use href="#mark"/></svg>
<details><summary>Opening hours</summary><p id="answer">From seven to noon.</p></details>
<dialog><h2 id="title">Delete it?</h2></dialog>
<div id="menu" popover style="width:200px"><p id="choice">Rename</p></div>
<p id="after">After it all</p>`

/** The layers of the page by name, as they show in the panel. */
const layer = (page: Page, name: string) =>
  page.evaluate((name) => {
    const graph = window.kalka?.getStore?.().graph
    const node = [...(graph?.getAllNodes() ?? [])].find((node) => node.name === name)
    if (!node || !graph) throw new Error(`No layer is called ${name}`)
    const { id, type, visible, width } = node
    return { id, type, visible, width, y: graph.getAbsolutePosition(id).y }
  }, name)

const pick = async (page: Page, name: string) => {
  const { id } = await layer(page, name)
  await page.evaluate((id) => window.kalka?.getStore?.().select([id]), id)
}

const undo = (page: Page) => page.keyboard.press('ControlOrMeta+z')

test('shapes of an SVG drag, and undo brings the code back', async ({ page }) => {
  const canvas = await writePage(page, PAGE)
  const before = await writtenCode(page)
  expect(await layer(page, 'bar')).toMatchObject({ type: 'RECTANGLE', width: 60 })
  await pick(page, 'bar')
  const { x, y, width, height } = await drawnBox(page, '#bar')
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width / 2 + 10, y + height / 2, { steps: 3 })
  // Holding the platform's key keeps it from snapping to what is around.
  await page.keyboard.down('ControlOrMeta')
  await page.mouse.move(x + width / 2 + 40, y + height / 2, { steps: 4 })
  // The drawing follows the pointer.
  await expect.poll(async () => (await drawnBox(page, '#bar')).x).toBeCloseTo(x + 40, 0)
  await page.mouse.up()
  await page.keyboard.up('ControlOrMeta')
  await expect.poll(() => writtenCode(page)).toContain('<rect id="bar" x="30" y="20" ')
  await undo(page)
  await expect.poll(() => writtenCode(page)).toBe(before)
  canvas.assertNoErrors()
})

test('a turned shape has a turned outline, and its gradient is edited in the panel', async ({
  page
}) => {
  const stops = (last: string) =>
    `<stop offset="0" stop-color="gold"/><stop offset="${last}" stop-color="tomato"/>`
  const canvas = await writePage(
    page,
    `<style>body{margin:0;width:400px;height:300px}#leaf{rotate:30deg;transform-origin:100px 100px}</style>
<svg width="200" height="200"><defs><linearGradient id="sun">${stops('1')}</linearGradient></defs><path id="leaf" d="M40 80h120v40h-120z" fill="url(#sun)"/></svg>`
  )
  const before = await writtenCode(page)
  await pick(page, 'leaf')
  const outline = () =>
    page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      const [id] = store?.state.selectedIds ?? []
      const { width, height, rotation } = store?.graph.getNode(id) ?? {}
      return [width, height, rotation].map((value) => Math.round(value ?? Number.NaN))
    })
  expect(await outline()).toEqual([120, 40, 30])

  await page.getByTestId('fill-picker-swatch').first().click()
  const handles = page.getByTestId('fill-picker-gradient-bar').getByRole('slider')
  await expect(handles).toHaveCount(2)
  await handles.last().press('ArrowLeft')
  await expect.poll(() => writtenCode(page)).toBe(before.replace(stops('1'), stops('99%')))
  await page.keyboard.press('Escape')
  await undo(page)
  await expect.poll(() => writtenCode(page)).toBe(before)
  canvas.assertNoErrors()
})

test('a pattern shows in the panel and can be hidden, and a circle repeats past its ends', async ({
  page
}) => {
  const canvas = await writePage(
    page,
    `<style>body{margin:0;width:400px;height:300px}</style>
<svg width="300" height="200"><defs><pattern id="dots" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="3"/></pattern><radialGradient id="sun" r=".2" fx=".4" spreadMethod="reflect"><stop offset="0" stop-color="gold"/><stop offset="1" stop-color="tomato"/></radialGradient></defs><rect id="dotted" width="90" height="90" fill="url(#dots)"/><rect id="sunny" x="100" width="90" height="90" fill="url(#sun)"/></svg>`
  )
  const before = await writtenCode(page)
  await pick(page, 'dotted')
  await page.getByTestId('fill-picker-swatch').click()
  await expect(page.getByText('Its tile is drawn by the SVG.')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Toggle visibility' }).last().click()
  await expect
    .poll(() => writtenCode(page))
    .toBe(before.replace('height="90" fill="url(#dots)"', 'height="90" fill="none"'))
  await undo(page)
  await expect.poll(() => writtenCode(page)).toBe(before)

  await pick(page, 'sunny')
  await page.getByTestId('fill-picker-swatch').click()
  const spread = page.getByTestId('fill-picker-gradient-spread')
  await expect(spread).toContainText('Mirror')
  await spread.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Repeat' }).click()
  await expect.poll(() => writtenCode(page)).toBe(before.replace('reflect', 'repeat'))
  canvas.assertNoErrors()
})

test('typing in the text of an SVG writes in its code, and its layer fits', async ({ page }) => {
  const canvas = await writePage(page, PAGE)
  const before = await writtenCode(page)
  const { width } = await layer(page, 'label')
  await pick(page, 'label')
  await typeOver(page, '#label', 'Sales of the year')
  await expect.poll(() => writtenCode(page)).toContain('font-size="12">Sales of the year</text>')
  await expect.poll(async () => (await layer(page, 'label')).width).toBeGreaterThan(width * 2)
  await undo(page)
  await expect.poll(() => writtenCode(page)).toBe(before)
  expect((await layer(page, 'label')).width).toBe(width)
  canvas.assertNoErrors()
})

test('an icon out of a sprite has its layers', async ({ page }) => {
  const canvas = await writePage(page, PAGE)
  expect(await layer(page, 'use')).toMatchObject({ type: 'GROUP' })
  expect(await layer(page, 'path')).toMatchObject({ type: 'VECTOR', width: 32 })
  canvas.assertNoErrors()
})

test('a closed answer opens to be typed in, and closes again', async ({ page }) => {
  const canvas = await writePage(page, PAGE)
  const before = await writtenCode(page)
  const { y } = await layer(page, 'After it all')
  await selectDrawn(page, 'details')
  await page.getByTestId('disclosure-section').getByRole('button', { name: 'Show content' }).click()
  await expect.poll(async () => (await layer(page, 'After it all')).y).toBeGreaterThan(y + 20)
  await typeOver(page, '#answer', 'From six to noon.')
  await expect
    .poll(() => writtenCode(page))
    .toBe(before.replace('From seven to noon.', 'From six to noon.'))
  await selectDrawn(page, '#after')
  await expect.poll(async () => (await layer(page, 'After it all')).y).toBe(y)
  await undo(page)
  await expect.poll(() => writtenCode(page)).toBe(before)
  canvas.assertNoErrors()
})

test('a closed dialog shows while it is selected, and can start open', async ({ page }) => {
  const canvas = await writePage(page, PAGE)
  const before = await writtenCode(page)
  const isDrawn = () => drawnBox(page, 'dialog').then(({ height }) => height > 0)
  expect(await isDrawn()).toBe(false)
  await pick(page, 'dialog')
  await expect.poll(isDrawn).toBe(true)
  await page.getByTestId('disclosure-section').locator('[data-property=disclosure-open]').click()
  await expect.poll(() => writtenCode(page)).toContain('<dialog open')
  await undo(page)
  await expect.poll(() => writtenCode(page)).toBe(before)
  await selectDrawn(page, '#after')
  await expect.poll(isDrawn).toBe(false)
  canvas.assertNoErrors()
})

test('a popover shows while something in it is edited, and hides again', async ({ page }) => {
  const canvas = await writePage(page, PAGE)
  const before = await writtenCode(page)
  const isDrawn = () => drawnBox(page, '#menu').then(({ height }) => height > 0)
  expect(await isDrawn()).toBe(false)
  await pick(page, 'Rename')
  await expect.poll(isDrawn).toBe(true)
  await typeOver(page, '#choice', 'Duplicate')
  await expect.poll(() => writtenCode(page)).toBe(before.replace('Rename', 'Duplicate'))
  expect(await isDrawn()).toBe(true)
  await undo(page)
  await expect.poll(() => writtenCode(page)).toBe(before)
  await selectDrawn(page, '#after')
  await expect.poll(isDrawn).toBe(false)
  canvas.assertNoErrors()
})
