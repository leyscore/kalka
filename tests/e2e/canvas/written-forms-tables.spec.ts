import { expect, test } from '#tests/e2e/fixtures'
import {
  drawnBox,
  openWrittenPage,
  selectDrawn,
  typeOver,
  writtenCode
} from '#tests/helpers/drawn-page'

const PAGE = `<style>body{margin:0;padding:32px;font:16px/1.5 Arial;background:#fff}input,select{display:block;width:260px;padding:8px 12px;margin:8px 0;border:1px solid #ccc;font:inherit}table{border-collapse:collapse;width:600px}td,th{padding:8px 12px;border-bottom:1px solid #ddd;text-align:left}</style>
<form><input name="name" placeholder="Your name"><input value="Lyon"><select><option>Rye</option><option selected>Wheat</option></select></form>
<table><thead><tr><th>Loaf</th><th>Price</th></tr></thead><tbody><tr><td>Oat</td><td>4 €</td></tr><tr><td>Corn</td><td></td></tr></tbody></table>`

test('typing in fields and cells writes in their code', async ({ page }) => {
  const canvas = await openWrittenPage(page, PAGE)
  await typeOver(page, 'input[name=name]', 'Full name')
  await expect
    .poll(() => writtenCode(page))
    .toContain('<input name="name" placeholder="Full name">')
  await typeOver(page, 'input[value]', 'Paris')
  await expect.poll(() => writtenCode(page)).toContain('<input value="Paris">')
  await typeOver(page, 'select', 'Spelt')
  await expect
    .poll(() => writtenCode(page))
    .toContain('<option>Rye</option><option selected>Spelt</option>')
  await typeOver(page, 'td', 'Barley')
  await expect.poll(() => writtenCode(page)).toContain('<td>Barley</td><td>4 €</td>')
  await typeOver(page, 'tr:last-child td:last-child', '5 €')
  await expect.poll(() => writtenCode(page)).toContain('<td>Corn</td><td>5 €</td>')
  canvas.assertNoErrors()
})

test('the panel sets up a field', async ({ page }) => {
  const canvas = await openWrittenPage(page, PAGE)
  const section = page.getByTestId('field-section')
  await selectDrawn(page, 'input[name=name]')
  await section.locator('[data-property=field-placeholder]').fill('First name')
  await page.keyboard.press('Enter')
  await section.locator('[data-property=field-required]').click()
  await expect
    .poll(() => writtenCode(page))
    .toContain('<input name="name" placeholder="First name" required>')

  await selectDrawn(page, 'select')
  await section.getByRole('textbox', { name: 'Add option' }).fill('Spelt')
  await page.keyboard.press('Enter')
  await expect(section.getByRole('button', { name: 'Show this option' })).toHaveCount(3)
  await section.getByRole('button', { name: 'Show this option' }).last().click()
  await expect
    .poll(() => writtenCode(page))
    .toContain('<option>Rye</option><option>Wheat</option><option selected>Spelt</option>')
  canvas.assertNoErrors()
})

test('rows and columns come and go, and undo brings the code back', async ({ page }) => {
  const canvas = await openWrittenPage(page, PAGE)
  const before = await writtenCode(page)
  await selectDrawn(page, 'td')
  await page.locator('[data-table-action=row-below]').click()
  await expect
    .poll(() => writtenCode(page))
    .toContain('<td>4 €</td></tr><tr><td>Oat</td><td>4 €</td>')

  const { x, y } = await drawnBox(page, 'td')
  await page.mouse.click(x + 20, y + 15, { button: 'right' })
  await page.getByTestId('context-table').hover()
  await page.getByRole('menuitem', { name: 'Move column right' }).click()
  await expect.poll(() => writtenCode(page)).toContain('<th>Price</th><th>Loaf</th>')

  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => writtenCode(page)).toContain('<th>Loaf</th><th>Price</th>')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => writtenCode(page)).toBe(before)
  canvas.assertNoErrors()
})

test('dragging the edge of a cell resizes its column', async ({ page }) => {
  const canvas = await openWrittenPage(page, PAGE)
  await selectDrawn(page, 'td')
  const { x, y, width, height } = await drawnBox(page, 'td')
  await page.mouse.move(x + width, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width - 40, y + height / 2, { steps: 4 })
  await page.mouse.move(x + width - 80, y + height / 2, { steps: 4 })
  // The whole column follows the pointer.
  await expect.poll(async () => (await drawnBox(page, 'th')).width).toBeLessThan(width - 60)
  await page.mouse.up()
  await expect
    .poll(() => writtenCode(page))
    .toMatch(/<th style="box-sizing: border-box; width: \d+px;">/)
  await expect.poll(async () => (await drawnBox(page, 'th')).width).toBeCloseTo(width - 80, 0)
  canvas.assertNoErrors()
})

test('a field keeps its border when it is resized', async ({ page }) => {
  const canvas = await openWrittenPage(page, PAGE)
  await selectDrawn(page, 'input[value]')
  const { x, y, width, height } = await drawnBox(page, 'input[value]')
  await page.mouse.move(x + width, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width + 30, y + height / 2, { steps: 4 })
  await page.mouse.move(x + width + 60, y + height / 2, { steps: 4 })
  await page.mouse.up()
  await expect
    .poll(() => writtenCode(page))
    .toMatch(/<input value="Lyon" style="width: \d+px; box-sizing: border-box;">/)
  canvas.assertNoErrors()
})
